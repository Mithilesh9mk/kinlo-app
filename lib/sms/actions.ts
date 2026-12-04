import { newTransactionId, savePersonalTransaction, deletePersonalTransaction } from '../personalTransactions';
import {
  PayeeCategories,
  Suggestion,
  categoryFor,
  rememberPayeeCategory,
  markHandled,
  restoreWaiting,
  setSplitAttempt,
  waitingSuggestions,
} from './storeCore';
import { loadAuto, loadPayeeCategories, loadSmsState, saveAuto, savePayeeCategories, saveSmsState } from './store';
import { AutoItem, recordAutoItem, removeAutoItem, selectForAuto, turnAutoOff, turnAutoOn } from './autoCore';
import { fetchMatchRecords } from './matchData';

/**
 * What the buttons on a suggestion do. Each one changes the on-phone state
 * and, for "Add as mine", saves a normal personal expense. A suggestion only
 * leaves the phone through that save (amount, payee, date, category, source
 * 'sms' and the hash).
 */

export interface AddedResult {
  txId: string;
  /** False when the same payment was already in Kinlo (another phone, a half-finished save). */
  created: boolean;
}

function isDuplicateError(e: unknown): boolean {
  const code = String((e as any)?.code ?? '');
  const msg = String((e as any)?.message ?? '').toLowerCase();
  return code === '23505' || msg.includes('duplicate key');
}

async function setState(uid: string, to: 'added' | 'skipped', id: string) {
  const state = await loadSmsState(uid);
  await saveSmsState(uid, markHandled(state, id, to, Date.now()));
}

/** One tap: save as a personal expense with the remembered or suggested category. */
export async function addSuggestionAsMine(uid: string, s: Suggestion, categories?: PayeeCategories): Promise<AddedResult> {
  const map = categories ?? (await loadPayeeCategories(uid));
  const txId = newTransactionId();
  try {
    await savePersonalTransaction({
      id: txId,
      amount: s.amount,
      merchant: s.payee,
      category: categoryFor(map, s),
      occurredAt: s.occurredAt,
      source: 'sms',
      sourceRef: s.id,
    });
  } catch (e) {
    if (isDuplicateError(e)) {
      await setState(uid, 'added', s.id);
      return { txId, created: false };
    }
    throw e;
  }
  // The expense is saved. If remembering that fails, a later scan finds the duplicate and marks it added.
  await setState(uid, 'added', s.id).catch(() => {});
  return { txId, created: true };
}

/** Undo for "Add as mine": delete the row we just made and put the suggestion back. */
export async function undoAddedSuggestion(uid: string, id: string, txId: string): Promise<void> {
  await deletePersonalTransaction(txId);
  const state = await loadSmsState(uid);
  await saveSmsState(uid, restoreWaiting(state, id));
}

/** "Not spending" / "Already added": handled without saving anything. */
export async function skipSuggestion(uid: string, id: string): Promise<void> {
  await setState(uid, 'skipped', id);
}

export async function markAddedWithoutSaving(uid: string, id: string): Promise<void> {
  await setState(uid, 'added', id);
}

export async function undoSkip(uid: string, id: string): Promise<void> {
  const state = await loadSmsState(uid);
  await saveSmsState(uid, restoreWaiting(state, id));
}

/** Remember that the user started a Split from this card; finishing it is noticed later by match. */
export async function startSplit(uid: string, id: string): Promise<void> {
  const state = await loadSmsState(uid);
  await saveSmsState(uid, setSplitAttempt(state, id, Date.now()));
}

export interface BatchResult {
  /** Rows created now, with the tx id each one needs for Undo. */
  created: { id: string; txId: string }[];
  /** Payments already in Kinlo (duplicate key): marked added, nothing new saved. */
  alreadyThere: number;
  /** Payments that failed to save: still waiting. */
  failed: number;
}

/** "Add all as mine": one expense per payment, same rules as the single tap. Never throws. */
export async function addAllAsMine(uid: string, list: Suggestion[]): Promise<BatchResult> {
  const categories = await loadPayeeCategories(uid);
  const out: BatchResult = { created: [], alreadyThere: 0, failed: 0 };
  for (const s of list) {
    try {
      const r = await addSuggestionAsMine(uid, s, categories);
      if (r.created) out.created.push({ id: s.id, txId: r.txId });
      else out.alreadyThere += 1;
    } catch {
      out.failed += 1;
    }
  }
  return out;
}

/** One Undo for the whole batch: deletes each row it made and puts the payments back on the list. */
export async function undoBatch(uid: string, created: { id: string; txId: string }[]): Promise<number> {
  let failed = 0;
  for (const c of created) {
    try {
      await undoAddedSuggestion(uid, c.id, c.txId);
    } catch {
      failed += 1;
    }
  }
  return failed;
}

/** The setting. Turning on only affects payments from now on. */
export async function setAutoAdd(uid: string, on: boolean): Promise<void> {
  const st = await loadAuto(uid);
  await saveAuto(uid, on ? turnAutoOn(st, Date.now()) : turnAutoOff(st));
}

/**
 * After a scan: add the new payments the user asked to be added automatically.
 * Skips anything that looks already added. If the duplicate check cannot run
 * (offline), adds nothing this time and tries again at the next scan. Never throws.
 */
export async function autoAddNew(uid: string): Promise<number> {
  try {
    const auto = await loadAuto(uid);
    if (!auto.on) return 0;
    const smsState = await loadSmsState(uid);
    // A payment the user is splitting right now is never auto-added in the meantime.
    const splitting = smsState.splitAttempt?.id;
    const waiting = waitingSuggestions(smsState).filter(
      (s) => new Date(s.occurredAt).getTime() >= auto.since && s.id !== splitting,
    );
    if (waiting.length === 0) return 0;
    const oldest = Math.min(...waiting.map((w) => new Date(w.occurredAt).getTime()));
    const records = await fetchMatchRecords(new Date(oldest - 3 * 86_400_000).toISOString());
    const picked = selectForAuto(auto, waiting, records);
    if (picked.length === 0) return 0;
    const categories = await loadPayeeCategories(uid);
    let added = 0;
    for (const s of picked) {
      // Stop at once if the user turned the setting off mid-scan.
      if (!(await loadAuto(uid)).on) break;
      try {
        const r = await addSuggestionAsMine(uid, s, categories);
        if (r.created) {
          const cur = await loadAuto(uid);
          await saveAuto(uid, recordAutoItem(cur, {
            id: s.id, txId: r.txId, amount: s.amount, payee: s.payee, occurredAt: s.occurredAt, addedAt: Date.now(),
          }));
          added += 1;
        }
      } catch {
        /* stays waiting, tried again at the next scan */
      }
    }
    return added;
  } catch {
    return 0;
  }
}

/** Remove one auto-added expense: delete it and keep the payment from coming back. */
export async function removeAutoAdded(uid: string, id: string, txId: string): Promise<void> {
  await deletePersonalTransaction(txId);
  await setState(uid, 'skipped', id);
  await saveAuto(uid, removeAutoItem(await loadAuto(uid), id));
}

/** Remember the category the user chose for a payee, so the next payment to it gets it. Never throws. */
export async function learnPayeeCategory(uid: string, payee: string | null | undefined, category: string | null | undefined): Promise<void> {
  try {
    if (!payee || !payee.trim() || !category) return;
    await savePayeeCategories(uid, rememberPayeeCategory(await loadPayeeCategories(uid), payee.trim(), category));
  } catch {
    /* learning is a convenience */
  }
}

/** One-tap category change on a waiting payment: applies to it and is remembered for the payee. */
export async function setSuggestionCategory(uid: string, s: Suggestion, category: string): Promise<void> {
  const state = await loadSmsState(uid);
  await saveSmsState(uid, {
    ...state,
    suggestions: state.suggestions.map((x) => (x.id === s.id ? { ...x, suggestedCategory: category } : x)),
  });
  await learnPayeeCategory(uid, s.payee, category);
}

/**
 * "Split instead" on an auto-added item: take the personal expense back out, put
 * the payment back on the waiting list marked as being split, and let the caller
 * open the split flow with it. If the split is never finished the payment is
 * simply waiting again.
 */
export async function splitInsteadOfAuto(uid: string, a: AutoItem): Promise<void> {
  // Put the payment back on the list first, so it can never be lost if a later step fails.
  const before = await loadSmsState(uid);
  await saveSmsState(uid, setSplitAttempt(restoreWaiting(before, a.id), a.id, Date.now()));
  try {
    await deletePersonalTransaction(a.txId);
  } catch (e) {
    await saveSmsState(uid, before);
    throw e;
  }
  await saveAuto(uid, removeAutoItem(await loadAuto(uid), a.id));
}
