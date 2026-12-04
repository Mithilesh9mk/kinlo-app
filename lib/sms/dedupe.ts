import type { ParsedPayment } from './types';

const TEN_MINUTES = 10 * 60_000;

/**
 * True when two parsed payments are the same money.
 *
 * - Same hash: same payment (same reference and amount, any sender).
 * - Otherwise: same amount within 10 minutes AND the same bank (or an unknown
 *   bank on either side). If both messages carry a reference and the
 *   references differ, they are two payments (two Rs 50 teas a minute apart).
 */
export function isSamePayment(a: ParsedPayment, b: ParsedPayment): boolean {
  if (a.sourceRef === b.sourceRef) return true;
  if (Math.abs(a.amount - b.amount) > 0.001) return false;
  const dt = Math.abs(new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime());
  if (dt > TEN_MINUTES) return false;
  if (a.ref && b.ref) return a.ref === b.ref;
  return !a.bank || !b.bank || a.bank === b.bank;
}

/**
 * Collapses duplicate messages (bank debit SMS plus UPI-app alert for one
 * payment) into one suggestion, keeping the earliest message and filling any
 * gap (payee, reference) from the later one. Input order does not matter.
 */
export function dedupePayments(payments: ParsedPayment[]): ParsedPayment[] {
  const sorted = [...payments].sort(
    (x, y) => new Date(x.occurredAt).getTime() - new Date(y.occurredAt).getTime(),
  );
  const out: ParsedPayment[] = [];
  for (const p of sorted) {
    const dupIndex = out.findIndex((q) => isSamePayment(q, p));
    if (dupIndex === -1) {
      out.push(p);
      continue;
    }
    const kept = out[dupIndex];
    out[dupIndex] = {
      ...kept,
      payee: kept.payee ?? p.payee,
      bank: kept.bank ?? p.bank,
      suggestedCategory: kept.suggestedCategory ?? p.suggestedCategory,
    };
  }
  return out;
}
