import type { ParsedPayment, PaymentKind } from './types';
import { classifyPayee } from './categorize';

/**
 * Pure state logic for waiting SMS suggestions. No storage, no React: the
 * thin wrapper in lib/sms/store.ts keeps this state in AsyncStorage on the
 * phone. Suggestions never reach the server; only a suggestion the user adds
 * becomes a normal expense.
 */

export type SuggestionState = 'waiting' | 'added' | 'skipped';

export interface Suggestion {
  /** The payment's one-way hash (also personal_transactions.source_ref). */
  id: string;
  amount: number;
  payee: string | null;
  occurredAt: string;
  bank: string | null;
  kind: PaymentKind;
  suggestedCategory: string | null;
  state: SuggestionState;
  /** ISO time the user added or skipped it, for the 60-day de-dup memory. */
  handledAt?: string;
}

export interface SplitAttempt {
  id: string;
  /** ms when the user tapped Split. */
  at: number;
}

export interface SmsState {
  suggestions: Suggestion[];
  splitAttempt?: SplitAttempt | null;
}

export const WAITING_DAYS = 30;
export const HANDLED_DAYS = 60;
export const MAX_ENTRIES = 300;
const DAY = 86_400_000;

export const emptyState = (): SmsState => ({ suggestions: [], splitAttempt: null });

export function pruneState(state: SmsState, now: number): SmsState {
  const keep = state.suggestions.filter((s) => {
    if (s.state === 'waiting') return now - new Date(s.occurredAt).getTime() <= WAITING_DAYS * DAY;
    const handled = s.handledAt ? new Date(s.handledAt).getTime() : new Date(s.occurredAt).getTime();
    return now - handled <= HANDLED_DAYS * DAY;
  });
  // Newest first; the cap drops the oldest handled entries before anything waiting.
  keep.sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
  let out = keep;
  if (out.length > MAX_ENTRIES) {
    const waiting = out.filter((s) => s.state === 'waiting');
    const handled = out.filter((s) => s.state !== 'waiting');
    out = [...waiting, ...handled.slice(0, Math.max(0, MAX_ENTRIES - waiting.length))].slice(0, MAX_ENTRIES);
    out.sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
  }
  const attempt = state.splitAttempt && out.some((s) => s.id === state.splitAttempt!.id) ? state.splitAttempt : null;
  return { suggestions: out, splitAttempt: attempt };
}

/**
 * Adds freshly parsed payments as waiting suggestions. Anything already known
 * (waiting, added or skipped) is ignored, so a re-scan never brings a handled
 * payment back. Payments older than the waiting window are ignored.
 */
export function addScanned(
  state: SmsState,
  parsed: ParsedPayment[],
  now: number,
): { state: SmsState; added: number } {
  const known = new Set(state.suggestions.map((s) => s.id));
  const fresh: Suggestion[] = [];
  for (const p of parsed) {
    if (known.has(p.sourceRef)) continue;
    if (now - new Date(p.occurredAt).getTime() > WAITING_DAYS * DAY) continue;
    known.add(p.sourceRef);
    fresh.push({
      id: p.sourceRef,
      amount: p.amount,
      payee: p.payee,
      occurredAt: p.occurredAt,
      bank: p.bank,
      kind: p.kind,
      suggestedCategory: p.suggestedCategory,
      state: 'waiting',
    });
  }
  const next = pruneState({ ...state, suggestions: [...state.suggestions, ...fresh] }, now);
  return { state: next, added: fresh.length };
}

export function markHandled(state: SmsState, id: string, to: 'added' | 'skipped', now: number): SmsState {
  return {
    ...state,
    suggestions: state.suggestions.map((s) =>
      s.id === id ? { ...s, state: to, handledAt: new Date(now).toISOString() } : s,
    ),
    splitAttempt: state.splitAttempt?.id === id ? null : state.splitAttempt ?? null,
  };
}

/** Undo: back to waiting. */
export function restoreWaiting(state: SmsState, id: string): SmsState {
  return {
    ...state,
    suggestions: state.suggestions.map((s) => {
      if (s.id !== id) return s;
      const { handledAt: _h, ...rest } = s;
      return { ...rest, state: 'waiting' };
    }),
  };
}

export function waitingSuggestions(state: SmsState): Suggestion[] {
  return state.suggestions
    .filter((s) => s.state === 'waiting')
    .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
}

export function setSplitAttempt(state: SmsState, id: string, at: number): SmsState {
  return { ...state, splitAttempt: { id, at } };
}

// -- payee to category memory ------------------------------------------------

export type PayeeCategories = Record<string, string>;
const MAX_PAYEES = 200;

const payeeKey = (payee: string) => payee.trim().toLowerCase();

export function rememberPayeeCategory(map: PayeeCategories, payee: string | null, category: string): PayeeCategories {
  if (!payee || !category) return map;
  const next = { ...map, [payeeKey(payee)]: category };
  const keys = Object.keys(next);
  if (keys.length > MAX_PAYEES) delete next[keys[0]];
  return next;
}

/** Category for a suggestion: what the user chose last time for this payee, else the parser's hint, else other. */
export function categoryFor(map: PayeeCategories, s: Pick<Suggestion, 'payee' | 'suggestedCategory'>): string {
  if (s.payee) {
    const remembered = map[payeeKey(s.payee)];
    if (remembered) return remembered;
  }
  // Classify again here so payments saved before the name list improved also benefit.
  return s.suggestedCategory ?? classifyPayee(s.payee) ?? 'other';
}
