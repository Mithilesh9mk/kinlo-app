import { newTransactionId, savePersonalTransaction, deletePersonalTransaction } from '../personalTransactions';
import {
  PayeeCategories,
  Suggestion,
  categoryFor,
  markHandled,
  restoreWaiting,
  setSplitAttempt,
} from './storeCore';
import { loadPayeeCategories, loadSmsState, saveSmsState } from './store';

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
  await setState(uid, 'added', s.id);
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
