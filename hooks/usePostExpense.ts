import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { useExpense } from '../context/ExpenseContext';
import { supabase } from '../lib/supabase';
import { useGlobalBalances } from '../context/GlobalBalancesContext';
import { dispatchPushNotification } from '../lib/pushDispatcher';
import { recordExpense } from '../lib/recalculateSettlements';
import { newTransactionId } from '../lib/idempotency';
import { createRecurringRule, type RepeatFrequency } from '../lib/recurringExpenses';
import { useAlert } from '../components/AppAlert';
import { formatINR } from '../lib/format';
import { resolveDescription } from '../lib/categories';
import { saveLastUsedRecipients } from '../lib/expenseLastUsed';
import { friendlyError, logError } from '../lib/friendlyError';
import { useSplitComputation } from './useSplitComputation';
import { withTimeout, runPostSave, TimeoutError, SAVE_TIMEOUT_MS, AUTH_TIMEOUT_MS, FOLLOW_UP_TIMEOUT_MS } from '../lib/postSaveFlow';
import { getSessionUser } from '../lib/currentUser';

/**
 * Saves the expense being built. This is split.tsx's old handleFinish, moved
 * here with the record_expense payload, notifications, draft handling and
 * success params unchanged.
 *
 * `repeat` is owned by the compose screen (it is picked in the split sheet).
 */
export function usePostExpense({ repeat, closeSheets }: { repeat: RepeatFrequency | null; closeSheets?: () => void }) {
  const router = useRouter();
  const { amount: amountStr, description, category, payer, payers, participants, splitMode, groupId, editTransactionId, editTransactionUpdatedAt, resetAfterPost, discardDraft } = useExpense();
  const { refreshBalances } = useGlobalBalances();
  const { showAlert } = useAlert();
  const { totalAmount, includedParticipants, includedCount, shares, isValidSplit } = useSplitComputation();

  const [isSubmitting, setIsSubmitting] = useState(false);

  // Idempotency key for this expense attempt, so a double-tap retries the same
  // row instead of minting a second transaction. Mirrors settle-up.tsx.
  const idempotencyKey = React.useRef(newTransactionId());

  // setIsSubmitting is async, so a fast double-tap can re-enter the handler
  // before the state flips. This ref blocks that synchronously.
  const submitInFlight = React.useRef(false);

  const post = async () => {
    if (!isValidSplit) return;
    if (submitInFlight.current) return;
    submitInFlight.current = true;
    setIsSubmitting(true);
    // Set once the expense is saved. After that the key must rotate and no
    // failure alert may show, whatever happens next (e.g. navigation throwing).
    let saved = false;
    // Set once the form has been emptied after the save, so the catch below never resets twice.
    let formReset = false;

    try {
      // 1. Get authenticated user
      const { data: authData } = await withTimeout(getSessionUser(), AUTH_TIMEOUT_MS, 'getUser');
      const currentUser = authData?.user;

      if (!currentUser) {
        showAlert("Not Logged In", "Please sign in to record expenses. Go to Settings > Sign Out, then sign in again.");
        setIsSubmitting(false);
        return;
      }

      // A blank description is saved as the category label (or "Expense"); a typed one is untouched.
      const finalDescription = resolveDescription(description, category);

      // 2. Use the REAL authenticated user's UUID
      const payerId = payer.isYou ? currentUser.id : payer.id;

      const parsedGroupId = groupId;

      // 3. Validate that we can use this payerId
      const effectivePayerId = payerId;

      // Reuse the stable per-attempt key so a retry targets the same row
      const txId = editTransactionId || idempotencyKey.current;

      // 4. Build the split list
      const splitRows = includedParticipants.map(p => ({
        user_id: p.isYou ? currentUser.id : p.id,
        share_amount: shares[p.id] || 0,
      }));

      // 5. One atomic call: transaction + splits + ledger rebuild.
      // See supabase/migrations/0009_record_expense.sql.
      // Contributions, when more than one person put money in. A single payer
      // sends nothing: record_expense() then treats paidBy as having covered
      // the whole amount.
      const payerRows = payers.length > 1
        ? payers.map(p => ({
            user_id: p.isYou ? currentUser.id : p.id,
            amount_paid: p.amount,
          }))
        : null;

      const expenseError = await withTimeout(recordExpense({
        transactionId: txId,
        amount: totalAmount,
        description: finalDescription,
        category,
        paidBy: effectivePayerId,
        splitType: splitMode,
        splits: splitRows,
        groupId: parsedGroupId ?? null,
        payers: payerRows,
        // Only sent on an edit. A create has nothing to conflict with.
        expectedUpdatedAt: editTransactionId ? (editTransactionUpdatedAt ?? null) : null,
      }), SAVE_TIMEOUT_MS, 'record_expense');

      if (expenseError) {
        console.error('Expense save error:', expenseError);

        // 40001 is the concurrency guard in record_expense(): someone else
        // changed this expense since it was opened. That is not a fault, it is
        // two people working at once, and it must not read like a crash.
        const isConflict =
          (expenseError as any).code === '40001' ||
          /changed this expense while you were editing/i.test(expenseError.message || '');

        logError('expense/split', expenseError);
        showAlert(
          isConflict ? 'Someone else edited this' : "Couldn't save that expense",
          isConflict
            ? `Someone else changed this expense while you were editing.

Nothing was saved, so their version is intact.`
            : friendlyError(expenseError, 'Something went wrong. Please try again.'),
        );
        return;
      }
      saved = true;
      let repeatFailed = false;

      // "Repeat this expense": the first one is already saved above; this stores
      // the template so the next ones are created when the due date comes
      // around (lib/recurringExpenses.ts). A failure here must not undo or hide
      // the saved expense, so it is reported and the flow carries on.
      if (repeat && !editTransactionId && payers.length <= 1) {
        const repeatError = await withTimeout(createRecurringRule({
          description: finalDescription,
          amount: totalAmount,
          category,
          splitType: splitMode,
          paidBy: effectivePayerId,
          splits: splitRows,
          groupId: parsedGroupId ?? null,
          frequency: repeat,
        }), FOLLOW_UP_TIMEOUT_MS, 'createRecurringRule').catch((e: unknown) => (e instanceof TimeoutError ? 'it took too long, check Repeating expenses later' : String((e as any)?.message ?? e)));
        if (repeatError) {
          // No alert: it is an RN Modal and we navigate right after, which risks
          // the Android blank screen. The success screen shows a toast instead.
          logError('expense/repeat', repeatError);
          repeatFailed = true;
        }
      }

      // Send push notification to 1-on-1 counterparty. Fires on an edit too
      // (Core Functionality Audit 2026-08-31 P2 §4.6).
      if (!parsedGroupId) {
        const counterparty = includedParticipants.find(p => !p.isYou);
        const counterpartyId = counterparty?.id;
        if (counterparty && counterpartyId) {
          const payerName = payer.isYou ? (currentUser.user_metadata?.full_name || 'Someone') : payer.name;
          // Specific money copy for a NEW expense, only from amounts already
          // computed here: when you paid, the other person owes their share;
          // when they paid, you owe them your share, so they are owed it.
          const theirShare = shares[counterparty.id] || 0;
          const myShare = shares[includedParticipants.find(p => p.isYou)?.id ?? ''] || 0;
          let newBody = `${payerName} added "${finalDescription}" for ${formatINR(totalAmount)}.`;
          if (payer.isYou && theirShare > 0) {
            newBody = `${payerName} added "${finalDescription}". You owe ${formatINR(theirShare)}.`;
          } else if (!payer.isYou && myShare > 0) {
            const myName = currentUser.user_metadata?.full_name || 'Someone';
            newBody = `${myName} added "${finalDescription}". You are owed ${formatINR(myShare)}.`;
          }
          dispatchPushNotification(
            [counterpartyId],
            editTransactionId ? 'Expense Updated ✏️' : 'New Expense Added 💸',
            editTransactionId
              ? `${payerName} edited "${finalDescription}" — now ${formatINR(totalAmount)}.`
              : newBody
          );
        }
      }

      // No recalculation here: record_expense() already rebuilt the ledger
      // inside the same database transaction as the write.

      // Dispatch push notification to group members (except the sender).
      // Same edit-coverage fix as the 1-on-1 branch above.
      if (parsedGroupId) {
        const groupUserIds = includedParticipants
          .map(p => p.isYou ? currentUser.id : p.id)
          .filter(id => id !== currentUser.id);

        if (groupUserIds.length > 0) {
          const senderName = currentUser.user_metadata?.full_name || 'Someone';
          if (editTransactionId) {
            dispatchPushNotification(
              groupUserIds,
              'Circle Expense Updated ✏️',
              `${senderName} edited "${finalDescription}" — now ${formatINR(totalAmount)}.`
            );
          } else if (payer.isYou) {
            // You paid, so each member owes their own share. Members with the
            // same share get one message; a zero share gets the generic copy.
            const byBody = new Map<string, string[]>();
            for (const p of includedParticipants) {
              if (p.isYou) continue;
              const share = shares[p.id] || 0;
              const body = share > 0
                ? `${senderName} added "${finalDescription}". You owe ${formatINR(share)}.`
                : `${senderName} added "${finalDescription}" for ${formatINR(totalAmount)}.`;
              byBody.set(body, [...(byBody.get(body) ?? []), p.id]);
            }
            byBody.forEach((ids, body) => dispatchPushNotification(ids, 'New Circle Expense 💸', body));
          } else {
            // Someone else paid: members' own shares are not all owed to you, so keep the total.
            dispatchPushNotification(
              groupUserIds,
              'New Circle Expense 💸',
              `${senderName} added "${finalDescription}" for ${formatINR(totalAmount)}.`
            );
          }
        }
      }

      // The save succeeded, so retire this key. Without rotating we'd upsert
      // over the expense we just wrote if the screen were somehow reused.
      // Remember who this was shared with, for the quick-pick row on the Add
      // expense screen. New expenses only; fire-and-forget, never blocks navigation.
      if (!editTransactionId) {
        void saveLastUsedRecipients(
          currentUser.id,
          groupId
            ? { kind: 'group', groupId }
            : { kind: 'friends', friends: participants.filter(p => !p.isYou).map(p => ({ id: p.id, name: p.name, image: p.image, initials: p.initials })) },
        );
      }

      // 7. Navigate to success
      const payerName = payer.isYou ? 'You' : payer.name;
      // Counting people rather than "friends besides me" is true in every case
      // (the payer can be excluded from the split).
      const otherPeople = includedParticipants.filter(p => !p.isYou);
      let splitDetails = `Split between ${includedCount} ${includedCount === 1 ? 'person' : 'people'}`;
      if (groupId) {
        splitDetails = `Split in Circle`;
      }

      // The draft has become a transaction. Keeping it would offer to
      // "resume" an expense that already exists, which is how you end up
      // posting the same thing twice. runPostSave discards it first, closes
      // any open sheet, and navigates even if the balance refresh hangs.
      //
      // push, not replace: this runs on the FIRST route of the nested modal
      // stack. Replacing the only route of a native modal stack with another
      // modal screen is the one thing the old 3-screen flow never did (it
      // replaced the third), and it is what left Android on a blank screen
      // that Back could not leave. With push the stack is [amount, success].
      // The form is emptied after the navigation (resetAfterPost, so it is not
      // autosaved as a new draft); success reads only its params.
      await runPostSave({
        closeSheets: () => closeSheets?.(),
        discardDraft,
        refresh: refreshBalances,
        navigate: () => {
        router.push({
          pathname: '/expense/success',
          params: {
            amount: totalAmount.toFixed(2),
            description: finalDescription,
            splitInfo: splitDetails,
            detailText: `${splitMode === 'equal' ? 'Equal' : splitMode === 'shares' ? 'Shares' : splitMode === 'percent' ? 'Percentage' : 'Exact'} split`,
            friendName: payerName,
            // Lets "View Details" open the transaction just written.
            transactionId: txId,
            // Title on the success screen: this is an edit or a new expense.
            kind: editTransactionId ? 'updated' : 'added',
            // The expense saved but its repeat rule did not: success shows a notice.
            ...(repeatFailed ? { repeatFailed: '1' } : {}),
            // Context for "Add another": the same circle, or the same single
            // friend, so the next expense starts where this one did.
            ...(groupId ? { groupId } : {}),
            ...(!groupId && otherPeople.length === 1
              ? { ctxFriendId: otherPeople[0].id, ctxFriendName: otherPeople[0].name }
              : {}),
            // Only when you paid, one other person is in a 1-on-1 split and
            // their own share is above zero, so "they owe you" is true.
            ...(!groupId && !editTransactionId && payer.isYou && otherPeople.length === 1 && (shares[otherPeople[0].id] || 0) > 0
              ? { remindId: otherPeople[0].id, remindName: otherPeople[0].name }
              : {}),
          }
        });
        },
        fallbackNavigate: () => router.replace('/'),
        reset: () => { formReset = true; resetAfterPost(); },
      });

    } catch (e: any) {
      console.error(e);
      logError('expense/split', e);
      // Once saved, a failure here (follow-up steps) is not a failed save.
      if (saved) {
        // Saved but something after it threw. Leaving the form filled would
        // let a second Save duplicate the expense (the key has rotated), so
        // empty it and go home. Log only, no alert.
        try {
          if (!formReset) { formReset = true; resetAfterPost(); }
          router.replace('/');
        } catch (e2) {
          console.warn('Recovery after save failed:', e2);
        }
      } else {
        showAlert(
          "Couldn't save that expense",
          e instanceof TimeoutError
            ? 'This is taking longer than it should. Check your connection and tap Save again. It will not be saved twice.'
            : friendlyError(e, "Something went wrong. Please try again."),
        );
      }
    } finally {
      // The save succeeded, so retire this key. Without rotating we'd upsert
      // over the expense we just wrote if the screen were somehow reused.
      if (saved) idempotencyKey.current = newTransactionId();
      // Runs for the early returns above too, so a failed attempt stays retryable
      submitInFlight.current = false;
      setIsSubmitting(false);
    }
  };

  return { post, isSubmitting };
}
