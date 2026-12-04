import { istDayNumber } from '../budget';

/**
 * Finds an expense Kinlo already has that looks like the same payment as a
 * waiting suggestion, so the card can say "Looks like Dinner, ₹1,200, 3 Dec"
 * and offer "Already added" instead of adding the money twice.
 *
 * Pure. The records come from lib/sms/matchData.ts: personal expenses, split
 * expenses (the whole bill, since the user may have paid all of it) and
 * settlements.
 */

export interface MatchRecord {
  id: string;
  /** Whole amount of the expense or settlement. */
  amount: number;
  /** ISO time of the expense. */
  at: string;
  /** Description, merchant or "Settlement". */
  label: string;
  kind: 'personal' | 'split' | 'settlement';
  /** ISO time the record was created in Kinlo, used to notice a Split saved after the user tapped it. */
  createdAt?: string;
}

const SAME_AMOUNT = 0.5;

export function findLikelyMatch(
  suggestion: { amount: number; occurredAt: string },
  records: MatchRecord[],
): MatchRecord | null {
  const day = istDayNumber(suggestion.occurredAt);
  let best: MatchRecord | null = null;
  let bestGap = Infinity;
  for (const r of records) {
    if (Math.abs(r.amount - suggestion.amount) > SAME_AMOUNT) continue;
    const gap = Math.abs(istDayNumber(r.at) - day);
    if (gap > 1) continue;
    if (gap < bestGap) {
      best = r;
      bestGap = gap;
    }
  }
  return best;
}

/** A match saved in Kinlo after `since` (ms): the user finished the Split they started from the card. */
export function findMatchSavedSince(
  suggestion: { amount: number; occurredAt: string },
  records: MatchRecord[],
  since: number,
): MatchRecord | null {
  return findLikelyMatch(
    suggestion,
    records.filter((r) => r.createdAt && new Date(r.createdAt).getTime() >= since),
  );
}
