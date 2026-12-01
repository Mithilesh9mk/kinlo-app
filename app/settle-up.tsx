import React, { useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { View, Text, ScrollView, TextInput, Modal, AppState, Linking, ActivityIndicator } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar } from '../components/Avatar';
import { useGlobalBalances } from '../context/GlobalBalancesContext';
import { useAlert } from '../components/AppAlert';
import { dispatchPushNotification } from '../lib/pushDispatcher';
import { recordSettlement } from '../lib/recalculateSettlements';
import { newTransactionId } from '../lib/idempotency';
import { fetchBalances, fetchBalanceRows, balanceMapForScope } from '../lib/balances';
import { formatINR } from '../lib/format';
import { Skeleton, SkeletonListRow } from '../components/Skeleton';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AnimatedListItem } from '../components/AnimatedListItem';
import { friendlyError, logError } from '../lib/friendlyError';

interface PaymentMethod {
  id: string;
  icon: string;
  label: string;
}

export const SETTLE_LAST_METHOD_KEY = 'kinlo.settleLastMethod.v1';

const METHODS: PaymentMethod[] = [
  { id: 'cash', icon: 'payments', label: 'Cash' },
  { id: 'upi', icon: 'qr-code', label: 'UPI' },
  { id: 'bank', icon: 'account-balance', label: 'Bank Transfer' },
  { id: 'other', icon: 'more-horiz', label: 'Other' }
];

export default function SettleUpScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { refreshBalances } = useGlobalBalances();
  const { showAlert } = useAlert();

  // Route Parameters
  const friendId = (params.friendId as string) || 'unknown';
  const friendName = (params.friendName as string) || 'Unknown Friend';
  const initialBalance = parseFloat(params.balance as string || '0.00');
  const status = (params.status as string) || 'owes'; // owes = you pay them, owed = they pay you
  const groupId = (params.groupId as string) || null;
  const groupName = (params.groupName as string) || null;
  const transactionId = (params.transactionId as string) || null;
  const transactionDescription = (params.transactionDescription as string) || null;

  // Selected Settle-up targets as states
  const [selectedFriendId, setSelectedFriendId] = useState<string>(friendId);
  const [selectedFriendName, setSelectedFriendName] = useState<string>(friendName);
  const [currentBalance, setCurrentBalance] = useState<number>(initialBalance);
  const [currentStatus, setCurrentStatus] = useState<string>(status);
  // Which ledger scope this settlement clears: null = direct (1-on-1), else a
  // circle's id. Seeded from the route param; the friend picker below sets it
  // once the chosen friend's scope has been resolved.
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(groupId);

  // Optional smaller starting amount (never above the scope's balance). The
  // circle screen passes what is owed to this person overall when that is
  // less than the circle's figure, so the default does not overpay.
  const suggestedParam = parseFloat((params.suggested as string) || '');
  const initialAmount =
    Number.isFinite(suggestedParam) && suggestedParam > 0 && suggestedParam < initialBalance
      ? suggestedParam
      : initialBalance;
  const [amount, setAmount] = useState(initialAmount);
  const [activeMethod, setActiveMethod] = useState<PaymentMethod>(METHODS[0]);
  // Remember the last method the user picked; Cash stays the default when
  // nothing is stored, the stored id is no longer offered, or UPI is stored
  // but the selected friend has no UPI ID on file.
  const userPickedMethod = React.useRef(false);
  const [storedMethodId, setStoredMethodId] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(SETTLE_LAST_METHOD_KEY)
      .then((id) => {
        if (!cancelled) setStoredMethodId(id);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    if (!storedMethodId || userPickedMethod.current) return;
    const found = METHODS.find((m) => m.id === storedMethodId);
    if (!found) return;
    if (found.id !== 'upi') {
      setActiveMethod(found);
      return;
    }
    // UPI only when the friend has an address saved; otherwise stay on Cash.
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(selectedFriendId)) return;
    let cancelled = false;
    (async () => {
      try {
        const { supabase } = await import('../lib/supabase');
        const { data } = await supabase.from('users').select('upi_address').eq('id', selectedFriendId).single();
        if (cancelled || userPickedMethod.current) return;
        setActiveMethod(data?.upi_address ? found : METHODS[0]);
      } catch {
        if (!cancelled && !userPickedMethod.current) setActiveMethod(METHODS[0]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [storedMethodId, selectedFriendId]);
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Idempotency key for this settlement attempt, so a double-tap or a retry
  // after a dropped connection targets the same row. Rotated after a
  // successful save — see processSettlement.
  const idempotencyKey = React.useRef(newTransactionId());

  // setIsSubmitting is async, so a fast double-tap can re-enter the handler
  // before the state flips. This ref blocks that synchronously. Mirrors
  // expense/split.tsx.
  const submitInFlight = React.useRef(false);

  // Edit overlay state
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [tempAmount, setTempAmount] = useState(initialAmount.toString());

  const handleSaveAmount = () => {
    const val = parseFloat(tempAmount);
    if (isNaN(val) || val <= 0) {
      showAlert('Invalid amount', 'Please enter a valid amount.');
      return;
    }
    if (val > currentBalance) {
      showAlert('Amount too high', `You cannot settle more than the outstanding balance of ${formatINR(currentBalance)}`);
      return;
    }
    setAmount(val);
    setIsEditOpen(false);
  };

  const [showUpiConfirm, setShowUpiConfirm] = useState(false);
  const appState = React.useRef(AppState.currentState);

  // Selector state for no-param entrance
  const [friendsList, setFriendsList] = useState<any[]>([]);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [friendsError, setFriendsError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedFriendId === 'unknown') {
      fetchActiveFriends();
    }
  }, [selectedFriendId]);

  // Reads the shared snapshot rather than running its own ledger query. The
  // old version filtered `.is('group_id', null)`, so group debts were missing
  // here while Home's total included them — Home showed money owed and this
  // screen said there was nothing to settle.
  const fetchActiveFriends = async () => {
    setLoadingFriends(true);
    setFriendsError(null);
    try {
      const { outstanding } = await fetchBalances();
      // Per-friend scope summary for the row subtitle. Best-effort: if it
      // fails the rows simply show no subtitle (tapping still resolves scopes).
      const scopeNotes: Record<string, string> = {};
      try {
        const { supabase } = await import('../lib/supabase');
        const { data: authData } = await supabase.auth.getUser();
        const myId = authData?.user?.id;
        if (myId) {
          const rows = await fetchBalanceRows(myId);
          const gids = Array.from(new Set(rows.filter(r => r.group_id).map(r => r.group_id as string)));
          const directMap = balanceMapForScope(rows, myId, null);
          const groupMaps = gids.map(gid => balanceMapForScope(rows, myId, gid));
          for (const f of outstanding) {
            const hasDirect = Math.abs(directMap[f.id] || 0) > 0.005;
            const circles = groupMaps.filter(m => Math.abs(m[f.id] || 0) > 0.005).length;
            if (hasDirect && circles > 0) {
              scopeNotes[f.id] = `across 1-on-1 and ${circles} ${circles === 1 ? 'circle' : 'circles'}`;
            } else if (circles > 1) {
              scopeNotes[f.id] = `across ${circles} circles`;
            }
          }
        }
      } catch (e) {
        console.warn('Could not summarise settle-up scopes:', e);
      }
      setFriendsList(
        outstanding.map(f => ({
          scopeNote: scopeNotes[f.id] ?? null,
          id: f.id,
          name: f.fullName,
          balance: Math.abs(f.balance),
          status: f.status,
          avatarUrl: f.avatarUrl,
          initials: f.initials,
        }))
      );
    } catch (err: any) {
      console.warn('Error fetching active friends:', err);
      logError('settle-up', err);
      setFriendsError(friendlyError(err, 'Could not load your balances.'));
    } finally {
      setLoadingFriends(false);
    }
  };

  // The list above shows each friend's COMBINED balance (direct + every
  // circle), but a settlement clears exactly one scope — the ledgers are never
  // netted against each other (see friend/[id].tsx handleSettleUp). So after a
  // pick we resolve that friend's scopes with the same helpers it uses: one
  // open scope is settled here; several are handed to the friend screen, which
  // already has the "Settle which balance?" chooser.
  const resolvingScope = React.useRef(false);

  const selectFriend = async (friend: any) => {
    if (resolvingScope.current) return;
    resolvingScope.current = true;
    try {
      const { supabase } = await import('../lib/supabase');
      const { data: authData } = await supabase.auth.getUser();
      const myId = authData?.user?.id;
      if (!myId) {
        showAlert('Not signed in', 'Please sign in again.');
        return;
      }

      const rows = await fetchBalanceRows(myId);
      const scopes: { groupId: string | null; balance: number }[] = [];

      const directBal = balanceMapForScope(rows, myId, null)[friend.id] || 0;
      if (Math.abs(directBal) > 0.005) {
        scopes.push({ groupId: null, balance: directBal });
      }
      const groupIds = Array.from(
        new Set(rows.filter(r => r.group_id).map(r => r.group_id as string))
      );
      for (const gid of groupIds) {
        const bal = balanceMapForScope(rows, myId, gid)[friend.id] || 0;
        if (Math.abs(bal) > 0.005) scopes.push({ groupId: gid, balance: bal });
      }

      if (scopes.length === 0) {
        showAlert('All settled up', `You have no outstanding balance with ${friend.name}.`);
        return;
      }

      if (scopes.length > 1) {
        router.replace({ pathname: `/friend/${friend.id}`, params: { friendName: friend.name } });
        return;
      }

      const scope = scopes[0];
      const scopeAmount = Math.abs(scope.balance);
      setSelectedGroupId(scope.groupId);
      setSelectedFriendId(friend.id);
      setSelectedFriendName(friend.name);
      setCurrentBalance(scopeAmount);
      setCurrentStatus(scope.balance > 0 ? 'owed' : 'owes');
      setAmount(scopeAmount);
      setTempAmount(scopeAmount.toFixed(2));
    } catch (err) {
      console.warn('Could not resolve settle-up scope:', err);
      showAlert('Could not check this balance', 'Please try again.');
    } finally {
      resolvingScope.current = false;
    }
  };

  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextAppState => {
      if (appState.current.match(/inactive|background/) && nextAppState === 'active') {
        if (activeMethod.id === 'upi' && pendingUpiPayment.current) {
          setShowUpiConfirm(true);
        }
      }
      appState.current = nextAppState;
    });

    return () => {
      subscription.remove();
    };
  }, [activeMethod]);

  const pendingUpiPayment = React.useRef(false);

  const processSettlement = async (methodName: string) => {
    if (submitInFlight.current) return;
    submitInFlight.current = true;
    setIsSubmitting(true);
    // Total still open with this friend across ALL scopes after this payment
    // lands. null = could not be determined, in which case the success screen
    // behaves exactly as it did before.
    let overallRemaining: number | null = null;
    try {
      const { supabase } = await import('../lib/supabase');
      const { data: authData } = await supabase.auth.getUser();
      
      const finalFriendId = selectedFriendId;

      if (authData?.user) {
        // (A lookup of the creditor's push_token used to live here. Its result
        // was never read, and push_token is no longer selectable by clients
        // (migration 0071); push delivery goes through the push-notify
        // function, which reads tokens with the service role.)

        // Who actually handed over the money. 'owed' means the friend owed me
        // and is now paying me back, so I am NOT the payer. Writing the payer
        // as the caller regardless — which this screen used to do — recorded
        // the settlement backwards and doubled the debt instead of clearing
        // it. record_settlement() applies the direction server-side because
        // RLS forbids the client from naming another user as payer on a
        // 1-on-1 row. See migrations/0005_record_settlement.sql.
        const payerIsMe = currentStatus !== 'owed';

        // What this settlement says about itself, kept short and kept true.
        //
        // The previous version composed:
        //
        //   You settled ₹418.67 for "<whole original description>" with
        //   Sarvesh. Remaining balance: ₹0.00 • 18 Aug 2026 at 12:04 (<note>)
        //
        // Three problems. It embedded an unbounded description inside another
        // unbounded description, which on a settlement-of-a-settlement grew
        // past the varchar(255) column and made Postgres reject the write with
        // 22001 — a valid payment failing on an opaque database error. It
        // baked a *timestamp* into a row that already has created_at, which
        // every screen renders from. And it froze a "Remaining balance"
        // snapshot into permanent text: true for a moment, misleading forever
        // after, which is exactly what §27 warns against — a derived balance
        // stored as though it were a fact.
        //
        // Now: who, how much, with whom, and what it was for. The column is
        // `text` as of migration 0025, so length is no longer a hard failure —
        // but a description nobody can read is its own kind of broken, so the
        // quoted part is still capped.
        const MAX_QUOTED = 40;
        const MAX_NOTE = 60;

        const quoted = transactionDescription
          ? (transactionDescription.length > MAX_QUOTED
              ? `${transactionDescription.slice(0, MAX_QUOTED - 1).trimEnd()}…`
              : transactionDescription)
          : null;

        const who = currentStatus === 'owed'
          ? `${selectedFriendName} settled ₹${amount.toFixed(2)} with You`
          : `You settled ₹${amount.toFixed(2)} with ${selectedFriendName}`;

        const trimmedNote = note.trim();
        const notePart = trimmedNote
          ? ` (${trimmedNote.length > MAX_NOTE ? `${trimmedNote.slice(0, MAX_NOTE - 1).trimEnd()}…` : trimmedNote})`
          : '';

        const fullDescription = quoted
          ? `${who} for "${quoted}"${notePart}`
          : `${who}${notePart}`;

        // Use the stable idempotency key generated on mount
        const txId = idempotencyKey.current;

        // One atomic call: writes the transaction with the correct payer, its
        // split, and rebuilds the ledger. Idempotent on txId.
        const settlementError = await recordSettlement({
          transactionId: txId,
          otherUserId: finalFriendId,
          amount,
          payerIsMe,
          description: fullDescription,
          groupId: selectedGroupId ?? null,
          // Which expense this pays down, when we arrived from one. The
          // expense detail screen subtracts linked settlements per participant
          // to decide whose Settle button to keep showing.
          settlesTransactionId: transactionId ?? null,
        });

        if (settlementError) {
          // The ledger refuses a settlement larger than the debt it would
          // clear, raising SQLSTATE 23514 (see migrations/0017). That is a
          // correct outcome — the two of you are already square — not a
          // malfunction, and presenting it as "Database Error" told the user
          // something was broken when nothing was.
          const isNothingOwed =
            settlementError.code === '23514' ||
            /already square|more than is outstanding/i.test(settlementError.message || '');

          if (isNothingOwed) {
            logError('settle-up', settlementError);
            showAlert(
              'Nothing to settle',
              "You're already square, or that's more than is owed. Check the amount and try again."
            );
          } else {
            logError('settle-up', settlementError);
            showAlert(
              'Could not record payment',
              `${friendlyError(settlementError, 'Something went wrong.')}\n\nNothing was saved. Please try again.`
            );
          }

          submitInFlight.current = false;
          setIsSubmitting(false);
          return;
        }

        // The original expense's 'settled' badge is maintained server-side now
        // (0012), inside the same database transaction as the settlement. This
        // screen used to stamp status='settled' here on the first settlement,
        // which on a three-way expense marked the whole thing settled and hid
        // the participants who still owed. The RPC flips it only once every
        // share is covered.

        // No recalculation here: record_settlement() already rebuilt the
        // ledger inside the same database transaction as the write.

        // Refresh the global balances
        try {
          await refreshBalances();
        } catch (balErr) {
          console.warn('Failed to refresh balances globally:', balErr);
        }

        // What is still open with this friend in EVERY scope. Scopes are never
        // netted, so this is the sum of each scope's absolute balance — a
        // direct debt and a circle debt in opposite directions must not read
        // as "square". Best effort: on failure the success screen falls back
        // to its per-scope wording.
        try {
          const rows = await fetchBalanceRows(authData.user.id);
          const scopeIds = new Set<string | null>(rows.map(r => r.group_id ?? null));
          scopeIds.add(null);
          let open = 0;
          scopeIds.forEach(gid => {
            const bal = balanceMapForScope(rows, authData.user!.id, gid)[finalFriendId] || 0;
            if (Math.abs(bal) > 0.005) open += Math.abs(bal);
          });
          overallRemaining = open;
        } catch (remErr) {
          console.warn('Could not compute overall remaining balance:', remErr);
        }

        if (txId) {
           const userName = authData.user.user_metadata?.full_name || 'A friend';
           dispatchPushNotification(
             [finalFriendId],
             'Payment Received 💸',
             // overallRemaining is the open amount between the two of you after
             // this payment (null when it could not be read: then say nothing extra).
             `${userName} recorded a payment of ${formatINR(amount)} to you.` +
               (overallRemaining === null
                 ? ''
                 : overallRemaining > 0.005
                   ? ` ${formatINR(overallRemaining)} is still open.`
                   : ' You are all settled up.'),
             { action: 'settlement_recorded' }
           );
         }

        // The save succeeded, so retire this key. The screen stays mounted
        // behind the route we replace to, and without rotating we'd upsert
        // over the settlement we just wrote if the user came back and
        // recorded another payment.
        idempotencyKey.current = newTransactionId();
      } else {
        // No session means nothing was written. Falling through would show the
        // success screen for a payment that was never recorded.
        showAlert('Not signed in', 'Please sign in again. Nothing was saved.');
        submitInFlight.current = false;
        setIsSubmitting(false);
        return;
      }
    } catch (e) {
      console.log('Error processing settlement', e);
      showAlert('Error', 'There was a problem recording the payment. Please try again.');
      submitInFlight.current = false;
      setIsSubmitting(false); // Only allow retry if it explicitly failed
      return;
    }

    // Confirm what just happened rather than dropping the user back onto the
    // previous screen with no acknowledgement. Adding an expense already ends
    // on a success screen; recording a payment now does too.
    router.replace({
      pathname: '/settle-success',
      params: {
        amount: amount.toFixed(2),
        friendName: selectedFriendName,
        youPaid: currentStatus !== 'owed' ? 'true' : 'false',
        remaining: Math.max(0, currentBalance - amount).toFixed(2),
        groupId: selectedGroupId || '',
        friendId: selectedFriendId || '',
        ...(overallRemaining !== null ? { overallRemaining: overallRemaining.toFixed(2) } : {}),
      },
    });
    // Note: No need to setIsSubmitting(false) on success since we are navigating away.
  };

  const firstName = (selectedFriendName || '').trim().split(' ')[0];
  const hasTarget = selectedFriendId !== 'unknown' && !!firstName && amount > 0;
  const ctaLabel =
    activeMethod.id === 'upi' && currentStatus !== 'owed'
      ? `Pay ${formatINR(amount)} via UPI`
      : hasTarget
        ? currentStatus === 'owed'
          ? `Record ${formatINR(amount)} received from ${firstName}`
          : `Record ${formatINR(amount)} paid to ${firstName}`
        : amount > 0
          ? `Record ${formatINR(amount)} payment`
          : 'Record Payment';

  const handleRecord = async () => {
    // Ref, not state: isSubmitting lags a fast double-tap by a render.
    if (submitInFlight.current) return;

    // Only launch the UPI pay intent when the USER is the payer. When status is
    // 'owed' the friend is paying me, so opening a UPI app aimed at the
    // friend's address would send money the wrong way — fall through and just
    // record it, like every other method.
    if (activeMethod.id === 'upi' && currentStatus !== 'owed') {
      try {
        const { supabase } = await import('../lib/supabase');

        // No hardcoded fallback address: if we can't resolve a real UPI ID
        // for this friend, abort loudly instead of silently opening a
        // payment intent against a placeholder that can't receive money.
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(selectedFriendId)) {
          showAlert('No UPI ID on file', `${selectedFriendName} doesn't have a UPI ID saved yet. Ask them to add one, or record this as Cash/Other instead.`);
          return;
        }

        const { data, error } = await supabase.from('users').select('upi_address').eq('id', selectedFriendId).single();
        if (error || !data?.upi_address) {
          showAlert('No UPI ID on file', `${selectedFriendName} doesn't have a UPI ID saved yet. Ask them to add one, or record this as Cash/Other instead.`);
          return;
        }
        const upiId = data.upi_address;

        const uri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(selectedFriendName)}&am=${amount.toFixed(2)}&cu=INR&tn=Kinlo`;
        const canOpen = await Linking.canOpenURL(uri);

        if (canOpen) {
          pendingUpiPayment.current = true;
          await Linking.openURL(uri);
        } else {
          showAlert('No UPI app found', `We couldn't find a UPI app on this device. If you already paid ${selectedFriendName} another way, confirm below — or record it as Cash/Other.`);
          pendingUpiPayment.current = true;
          setTimeout(() => setShowUpiConfirm(true), 1500);
        }
      } catch (e) {
        console.error(e);
        // A launch error means no payment happened as far as we know, so never
        // record money silently — the user decides whether they paid by hand.
        pendingUpiPayment.current = false;
        showAlert(
          'Could not open UPI app',
          `We couldn't open your UPI app. If you already paid ${selectedFriendName} another way, you can record it manually.`,
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Record manually', onPress: () => processSettlement(activeMethod.label) },
          ]
        );
      }
    } else {
      processSettlement(activeMethod.label);
    }
  };

  const isPartial = amount < currentBalance;

  // Scope caption for the hero. The circle name is only trusted while the
  // selected scope is still the one the route arrived with — after the friend
  // picker changes selectedGroupId, groupName would be stale, and no name is
  // available without a new query, so show nothing rather than guess. The
  // expense description likewise belongs to the original route's friend only.
  const scopeLabel = selectedGroupId
    ? (selectedGroupId === groupId ? groupName : null)
    : 'Direct balance';
  const expenseLabel =
    transactionDescription && selectedFriendId === friendId
      ? `For: ${transactionDescription}`
      : null;
  const scopeCaption = [scopeLabel, expenseLabel].filter(Boolean).join(' · ');

  // Selector View for unspecified friend
  if (selectedFriendId === 'unknown') {
    return (
      <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
        {/* Header */}
        <View className="flex-row items-center justify-between px-5 h-16 w-full z-50">
          <AnimatedPressable 
            onPress={() => router.back()}
            className="w-10 h-10 items-center justify-center rounded-full hover:bg-surface-container active:bg-surface-container"
          >
            <MaterialIcons name="arrow-back" size={24} color="#1c1c19" />
          </AnimatedPressable>
          <Text className="font-headline-md text-xl text-primary font-semibold">Select Friend</Text>
          <View className="w-10" />
        </View>

        {loadingFriends ? (
          // Shaped like the outstanding-balances list underneath, so the rows
          // do not shift position when the real ones arrive.
          <View className="flex-1 px-5 pt-2">
            <Skeleton width="42%" height={11} style={{ marginBottom: 16 }} />
            {[0, 1, 2, 3].map(i => (
              <View
                key={i}
                className="p-4 rounded-2xl mb-3"
                style={{
                  backgroundColor: 'rgba(255,255,255,0.72)',
                  borderWidth: 1,
                  borderColor: 'rgba(0,0,0,0.05)',
                }}
              >
                <SkeletonListRow avatarSize={48} />
              </View>
            ))}
          </View>
        ) : friendsError ? (
          // Never fall through to "All Settled Up!" on a failed load — that
          // tells the user they owe nothing when we simply do not know.
          <View className="flex-1 items-center justify-center px-6">
            <MaterialIcons name="error-outline" size={40} color="#ba1a1a" />
            <Text className="text-on-surface font-bold text-lg mb-1 mt-3">Could not load balances</Text>
            <Text className="text-on-surface-variant text-center max-w-xs text-sm">{friendsError}</Text>
            <AnimatedPressable onPress={fetchActiveFriends} className="mt-5 bg-primary px-6 py-3 rounded-xl">
              <Text className="text-white font-semibold">Try Again</Text>
            </AnimatedPressable>
          </View>
        ) : friendsList.length === 0 ? (
          <View className="flex-1 items-center justify-center px-6">
            <View className="w-16 h-16 rounded-full bg-[#caead6] items-center justify-center mb-4">
              <MaterialIcons name="done-all" size={32} color="#004c22" />
            </View>
            <Text className="text-on-surface font-bold text-lg mb-1">All Settled Up!</Text>
            <Text className="text-on-surface-variant text-center max-w-xs text-sm">
              You don't have any outstanding balances with your friends.
            </Text>
            <AnimatedPressable
              onPress={() => router.replace('/expense/amount')}
              className="mt-6 bg-primary px-6 py-3 rounded-xl active:scale-95"
              accessibilityRole="button"
              accessibilityLabel="Add an expense"
            >
              <Text className="text-white font-semibold">Add an expense</Text>
            </AnimatedPressable>
            <AnimatedPressable
              onPress={() => router.back()}
              className="mt-3 px-6 py-3 rounded-xl"
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Text className="text-primary font-semibold">Go Back</Text>
            </AnimatedPressable>
          </View>
        ) : (
          <ScrollView className="flex-1 px-5 pt-2" contentContainerStyle={{ paddingBottom: 40 }}>
            <Text className="font-label-md text-xs font-bold text-on-surface-variant uppercase tracking-wider pl-1 mb-4">
              Outstanding Balances
            </Text>
            {friendsList.map((friend, index) => (
              <AnimatedListItem key={friend.id} index={index}>
                <AnimatedPressable
                  onPress={() => selectFriend(friend)}
                  className="p-4 rounded-2xl flex-row items-center justify-between bg-white border border-outline-variant/20 mb-3"
                  style={{
                    shadowColor: '#1c1917',
                    shadowOffset: { width: 0, height: 2 },
                    shadowOpacity: 0.04,
                    shadowRadius: 8,
                    elevation: 1,
                  }}
                >
                  <View className="flex-row items-center space-x-3">
                    <View className="w-12 h-12 rounded-full bg-secondary-container items-center justify-center overflow-hidden">
                      <Avatar
                        uri={friend.avatarUrl}
                        initials={friend.initials}
                        textClassName="text-primary font-bold text-base"
                      />
                    </View>
                    <View style={{ marginLeft: 8 }}>
                      <Text className="font-semibold text-on-surface text-base">
                        {friend.name}
                      </Text>
                      {friend.scopeNote ? (
                        <Text className="text-xs text-on-surface-variant">{friend.scopeNote}</Text>
                      ) : null}
                    </View>
                  </View>
                  <View className="items-end">
                    <View className="flex-row items-center">
                      <MaterialIcons
                        name={friend.status === 'owed' ? 'arrow-downward' : 'arrow-upward'}
                        size={14}
                        color={friend.status === 'owed' ? '#004c22' : '#ba1a1a'}
                      />
                      <Text
                        className={`font-bold text-base ${friend.status === 'owed' ? 'text-primary' : 'text-error'}`}
                        style={{ fontVariant: ['tabular-nums'] }}
                      >
                        {friend.status === 'owed' ? formatINR(friend.balance, { signed: true }) : formatINR(-friend.balance)}
                      </Text>
                    </View>
                    <Text className="text-xs text-on-surface-variant">
                      {friend.status === 'owed' ? 'owes you' : 'you owe'}
                    </Text>
                  </View>
                </AnimatedPressable>
              </AnimatedListItem>
            ))}
          </ScrollView>
        )}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      {/* Top Header */}
      <View className="flex-row items-center justify-between px-5 h-16 w-full z-50">
        <AnimatedPressable 
          onPress={() => router.back()}
          className="w-10 h-10 items-center justify-center rounded-full hover:bg-surface-container active:bg-surface-container"
        >
          <MaterialIcons name="arrow-back" size={24} color="#1c1c19" />
        </AnimatedPressable>
        <Text className="font-headline-md text-xl text-primary font-semibold">Settle Up</Text>
        <AnimatedPressable 
          onPress={() => router.back()}
          className="w-10 h-10 items-center justify-center rounded-full hover:bg-surface-container active:bg-surface-container"
        >
          <MaterialIcons name="close" size={24} color="#1c1c19" />
        </AnimatedPressable>
      </View>

      <ScrollView className="flex-1 px-5" contentContainerStyle={{ paddingBottom: 140 }}>
        <View className="max-w-xl mx-auto w-full space-y-6 pt-4">
          
          {/* Visual Hero Card - Flow Indicator */}
          <View 
            className="p-6 rounded-3xl items-center relative overflow-hidden"
            style={{
              backgroundColor: 'rgba(255, 255, 255, 0.72)',
              borderWidth: 1,
              borderColor: 'rgba(255, 255, 255, 0.35)',
              shadowColor: '#1c1917',
              shadowOffset: { width: 0, height: 8 },
              shadowOpacity: 0.06,
              shadowRadius: 32,
              elevation: 2,
            }}
          >
            <View className="absolute -top-12 -right-12 w-48 h-48 bg-primary/5 rounded-full blur-3xl" />
            
            {/* Flow avatars */}
            <View className="flex-row items-center justify-center space-x-6 mb-4 w-full">
              {currentStatus === 'owed' ? (
                <>
                  {/* Friend */}
                  <View className="items-center">
                    <View className="w-14 h-14 rounded-full border-2 border-primary-fixed-dim bg-secondary-container items-center justify-center overflow-hidden">
                      <Text className="text-primary font-bold text-lg">
                          {selectedFriendName.split(' ').map(n => n.charAt(0)).join('').toUpperCase().slice(0,2)}
                        </Text>
                    </View>
                    <Text className="text-xs font-semibold text-on-surface-variant mt-1.5">{selectedFriendName.split(' ')[0]}</Text>
                  </View>

                  {/* Arrow spacer */}
                  <View className="items-center justify-center pt-2">
                    <MaterialIcons name="arrow-forward" size={24} color="#004c22" />
                    <View className="w-8 h-0.5 bg-outline-variant/50 mt-1" />
                  </View>

                  {/* You */}
                  <View className="items-center">
                    {/* Was a hardcoded lh3.googleusercontent.com/aida-public
                        URL — one of the expiring generated-image links — so
                        this rendered as a blank circle once it lapsed. It was
                        never the signed-in user's real avatar anyway, so it
                        now just falls back to a "Y" initial. */}
                    <Avatar
                      uri={null}
                      initials="Y"
                      size={56}
                      style={{ borderWidth: 2, borderColor: '#8bd79b' }}
                    />
                    <Text className="text-xs font-semibold text-on-surface-variant mt-1.5">You</Text>
                  </View>
                </>
              ) : (
                <>
                  {/* You */}
                  <View className="items-center">
                    {/* Was a hardcoded lh3.googleusercontent.com/aida-public
                        URL — one of the expiring generated-image links — so
                        this rendered as a blank circle once it lapsed. It was
                        never the signed-in user's real avatar anyway, so it
                        now just falls back to a "Y" initial. */}
                    <Avatar
                      uri={null}
                      initials="Y"
                      size={56}
                      style={{ borderWidth: 2, borderColor: '#8bd79b' }}
                    />
                    <Text className="text-xs font-semibold text-on-surface-variant mt-1.5">You</Text>
                  </View>

                  {/* Arrow spacer */}
                  <View className="items-center justify-center pt-2">
                    <MaterialIcons name="arrow-forward" size={24} color="#004c22" />
                    <View className="w-8 h-0.5 bg-outline-variant/50 mt-1" />
                  </View>

                  {/* Friend */}
                  <View className="items-center">
                    <View className="w-14 h-14 rounded-full border-2 border-primary-fixed-dim bg-secondary-container items-center justify-center overflow-hidden">
                      <Text className="text-primary font-bold text-lg">
                          {selectedFriendName.split(' ').map(n => n.charAt(0)).join('').toUpperCase().slice(0,2)}
                        </Text>
                    </View>
                    <Text className="text-xs font-semibold text-on-surface-variant mt-1.5">{selectedFriendName.split(' ')[0]}</Text>
                  </View>
                </>
              )}
            </View>

            {/* Subtext */}
            <Text className="text-sm font-semibold text-on-surface-variant text-center mb-4">
              {currentStatus === 'owed' ? `${selectedFriendName.split(' ')[0]} is paying You` : `You are paying ${selectedFriendName.split(' ')[0]}`}
            </Text>

            {/* Display recorded sum */}
            <View className="flex-row items-center justify-center space-x-2">
              <Text className="font-display-lg text-4xl font-bold text-primary">{formatINR(amount)}</Text>
              <AnimatedPressable 
                onPress={() => {
                  setTempAmount(amount.toFixed(2));
                  setIsEditOpen(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Edit amount"
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                className="w-8 h-8 rounded-full bg-surface-container-high items-center justify-center active:scale-90"
              >
                <MaterialIcons name="edit" size={16} color="#404940" />
              </AnimatedPressable>
            </View>

            {/* Status settlement badge */}
            <View className="mt-4">
              <View className={`px-3 py-1 rounded-full ${isPartial ? 'bg-surface-container-high' : 'bg-[#DCFCE7]'}`}>
                <Text className={`font-semibold text-xs ${isPartial ? 'text-on-surface-variant' : 'text-primary'}`}>
                  {isPartial ? 'Partial settlement' : 'Full settlement'}
                </Text>
              </View>
            </View>

            {/* Which balance / expense this settles. Display only. Renders
                nothing when there is nothing to say, so the hero does not gain
                an empty gap. */}
            {scopeCaption ? (
              <Text className="text-xs text-on-surface-variant text-center mt-3" numberOfLines={2}>
                {scopeCaption}
              </Text>
            ) : null}
            {isPartial ? (
              <Text className="text-xs text-on-surface-variant text-center mt-1">
                {formatINR(Math.max(0, currentBalance - amount))} left after this
              </Text>
            ) : null}
          </View>

          {/* Matrix of payment method matrix options */}
          <View className="space-y-3">
            <Text className="font-label-md text-xs font-bold text-on-surface-variant uppercase tracking-wider pl-1">
              {currentStatus === 'owed' ? `How did ${(selectedFriendName || '').trim().split(' ')[0] || 'they'} pay you?` : 'How did you pay?'}
            </Text>
            <View className="flex-row flex-wrap justify-between">
              {METHODS.map(method => {
                const isActive = activeMethod.id === method.id;
                return (
                  <AnimatedPressable
                    key={method.id}
                    onPress={() => {
                      userPickedMethod.current = true;
                      setActiveMethod(method);
                      AsyncStorage.setItem(SETTLE_LAST_METHOD_KEY, method.id).catch(() => {});
                    }}
                    className="p-4 flex-col items-center justify-center rounded-2xl w-[48%] h-24 mb-4 border transition-all"
                    style={{
                      backgroundColor: isActive ? 'rgba(202, 234, 214, 0.2)' : 'rgba(255, 255, 255, 0.72)',
                      borderColor: isActive ? '#004c22' : 'rgba(255, 255, 255, 0.35)',
                      borderWidth: isActive ? 2 : 1,
                      shadowColor: '#1c1917',
                      shadowOffset: { width: 0, height: 4 },
                      shadowOpacity: isActive ? 0.08 : 0,
                      shadowRadius: 16,
                    }}
                  >
                    <MaterialIcons 
                      name={method.icon as any} 
                      size={26} 
                      color={isActive ? "#004c22" : "#707a6f"} 
                      className="mb-1"
                    />
                    <Text className={`font-semibold text-sm ${isActive ? 'text-primary font-bold' : 'text-on-surface'}`}>
                      {method.label}
                    </Text>
                  </AnimatedPressable>
                );
              })}
            </View>
          </View>

          {/* Add optional note input */}
          <View 
            className="p-4 rounded-2xl flex-row items-center space-x-3"
            style={{
              backgroundColor: 'rgba(255, 255, 255, 0.72)',
              borderWidth: 1,
              borderColor: 'rgba(255, 255, 255, 0.35)',
            }}
          >
            <MaterialIcons name="edit-note" size={22} color="#707a6f" />
            <TextInput 
              value={note}
              onChangeText={setNote}
              placeholder="Add a note (optional)"
              placeholderTextColor="rgba(64, 73, 64, 0.4)"
              className="flex-1 font-body text-base text-on-surface p-0 focus:outline-none"
            />
          </View>

        </View>
      </ScrollView>

      {/* Fixed bottom action CTA */}
      <View className="absolute bottom-0 left-0 w-full px-5 pb-8 pt-4 bg-gradient-to-t from-surface via-surface/95 to-transparent">
        <AnimatedPressable
          onPress={handleRecord}
          className="w-full h-14 bg-primary rounded-xl flex-row items-center justify-center shadow-md active:scale-95 duration-100 mb-3"
        >
          <MaterialIcons name="check-circle" size={20} color="white" className="mr-2" />
          <Text className="text-white font-semibold text-base" style={{ marginLeft: 6 }}>
            {ctaLabel}
          </Text>
        </AnimatedPressable>
        <Text className="text-xs text-on-surface-variant text-center leading-relaxed">
          This doesn't send money. It records that a payment was made.
        </Text>
      </View>

      {/* Edit Amount Modal Overlay */}
      <Modal
        visible={isEditOpen}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsEditOpen(false)}
      >
        <View className="flex-1 bg-black/35 items-center justify-center px-6">
          <View 
            className="w-full max-w-xs rounded-3xl p-6"
            style={{
              backgroundColor: 'rgba(252, 249, 244, 0.98)',
              borderWidth: 1,
              borderColor: 'rgba(255, 255, 255, 0.4)',
              shadowColor: '#1c1917',
              shadowOffset: { width: 0, height: 10 },
              shadowOpacity: 0.12,
              shadowRadius: 30,
              elevation: 4
            }}
          >
            <Text className="font-headline text-lg font-bold text-on-surface text-center mb-4">Edit Amount</Text>
            
            <View className="flex-row items-center justify-center space-x-1 mb-6 border-b border-outline-variant/40 pb-2">
              <Text className="text-2xl font-bold text-on-surface-variant">₹</Text>
              <TextInput
                value={tempAmount}
                onChangeText={setTempAmount}
                keyboardType="numeric"
                autoFocus={true}
                className="font-headline text-3xl font-bold text-primary w-[140px] text-center"
              />
            </View>

            <View className="flex-row gap-3">
              <AnimatedPressable 
                onPress={() => setIsEditOpen(false)}
                className="flex-1 h-11 rounded-xl border border-outline-variant items-center justify-center active:scale-95 bg-white/40"
              >
                <Text className="text-on-surface-variant font-semibold text-sm">Cancel</Text>
              </AnimatedPressable>
              <AnimatedPressable 
                onPress={handleSaveAmount}
                className="flex-1 h-11 bg-primary rounded-xl items-center justify-center active:scale-95 shadow-sm"
              >
                <Text className="text-white font-semibold text-sm">Save</Text>
              </AnimatedPressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* UPI Resume Confirm Modal Overlay */}
      <Modal
        visible={showUpiConfirm}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowUpiConfirm(false)}
      >
        <View className="flex-1 bg-black/40 justify-center items-center px-6">
          <View className="w-full max-w-sm rounded-3xl p-6 bg-surface border border-outline-variant/30">
            <View className="w-12 h-12 rounded-full bg-[#DCFCE7] items-center justify-center self-center mb-4">
               <MaterialIcons name="qr-code" size={24} color="#004c22" />
            </View>
            <Text className="font-headline text-lg font-bold text-on-surface text-center mb-2">Did you complete the payment?</Text>
            <Text className="text-sm text-on-surface-variant text-center leading-relaxed mb-6">
              You returned from your UPI app. If you successfully sent the money to {selectedFriendName.split(' ')[0]}, we will record the settlement.
            </Text>
            <View className="flex-row gap-3">
              <AnimatedPressable 
                onPress={() => { setShowUpiConfirm(false); pendingUpiPayment.current = false; }}
                className="flex-1 h-12 rounded-xl border border-outline-variant items-center justify-center bg-white/40"
              >
                <Text className="text-on-surface-variant font-semibold text-sm">Cancel</Text>
              </AnimatedPressable>
              <AnimatedPressable 
                onPress={() => {
                  setShowUpiConfirm(false);
                  pendingUpiPayment.current = false;
                  processSettlement('UPI');
                }}
                className="flex-1 h-12 bg-primary rounded-xl items-center justify-center shadow-sm"
              >
                <Text className="text-white font-semibold text-sm">Yes, Paid</Text>
              </AnimatedPressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
