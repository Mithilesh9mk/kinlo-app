import type { Suggestion } from './storeCore';
import type { MatchRecord } from './match';
import { findLikelyMatch } from './match';

/**
 * "Add payments automatically": an opt-in setting, off by default. When on,
 * payments that arrive AFTER it was turned on are added to personal spending
 * without a tap. Payments already waiting stay on the list for the user to
 * review. Everything here is pure; storage is in store.ts, saving in actions.ts.
 */

export interface AutoItem {
  /** The payment's hash (same as personal_transactions.source_ref). */
  id: string;
  txId: string;
  amount: number;
  payee: string | null;
  /** ISO time of the payment. */
  occurredAt: string;
  /** ms when Kinlo added it. */
  addedAt: number;
}

export interface AutoState {
  on: boolean;
  /** ms when the setting was turned on; only payments after this are auto-added. */
  since: number;
  items: AutoItem[];
}

export const AUTO_KEEP_DAYS = 60;
export const AUTO_MAX_ITEMS = 300;
const DAY = 86_400_000;

export const emptyAuto = (): AutoState => ({ on: false, since: 0, items: [] });

export function turnAutoOn(state: AutoState, now: number): AutoState {
  return { ...state, on: true, since: now };
}

/** Turning off stops auto-adding. Items already added (and their labels) stay. */
export function turnAutoOff(state: AutoState): AutoState {
  return { ...state, on: false };
}

/**
 * Which waiting payments to auto-add now: made after the setting was turned on,
 * and not looking like something already in Kinlo (those stay for the user to review).
 */
export function selectForAuto(state: AutoState, waiting: Suggestion[], records: MatchRecord[]): Suggestion[] {
  if (!state.on) return [];
  return waiting.filter(
    (s) => new Date(s.occurredAt).getTime() >= state.since && !findLikelyMatch(s, records),
  );
}

export function recordAutoItem(state: AutoState, item: AutoItem): AutoState {
  if (state.items.some((i) => i.id === item.id)) return state;
  return { ...state, items: [item, ...state.items] };
}

export function removeAutoItem(state: AutoState, id: string): AutoState {
  return { ...state, items: state.items.filter((i) => i.id !== id) };
}

export function pruneAuto(state: AutoState, now: number): AutoState {
  const items = state.items
    .filter((i) => now - i.addedAt <= AUTO_KEEP_DAYS * DAY)
    .slice(0, AUTO_MAX_ITEMS);
  return items.length === state.items.length ? state : { ...state, items };
}

/** Auto-added since the user last looked: for the one-time "Kinlo added N payments" line. */
export function unseenAuto(state: AutoState, seenAt: number): { count: number; total: number } {
  const fresh = state.items.filter((i) => i.addedAt > seenAt);
  return { count: fresh.length, total: fresh.reduce((sum, i) => sum + i.amount, 0) };
}
