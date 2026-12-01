import { useMemo } from 'react';
import { useExpense } from '../context/ExpenseContext';
import { calculateEqualSplit, calculatePercentSplit, calculateSharesSplit, validateExactSplit } from '../lib/splitCalculator';
import { formatINR } from '../lib/format';

// Display-only: the group flow's "You" carries the auth uid while the default payer is 'you'.
export const isSamePerson = (a: { id: string; isYou?: boolean }, b: { id: string; isYou?: boolean }) =>
  a.id === b.id || (!!a.isYou && !!b.isYou);

/**
 * Shares and validation for the expense being built. Shared by the compose
 * screen (summary line, Save button) and the split sheet (inputs, status) so
 * both always agree on what would be posted. Moved out of the old split.tsx
 * unchanged.
 */
export function useSplitComputation() {
  const { amount: amountStr, payer, payers, participants, splitMode, groupId } = useExpense();

  const totalAmount = parseFloat(amountStr || '0');
  const includedParticipants = participants.filter(p => p.included);
  const includedCount = includedParticipants.length;

  // Calculate current shares
  const shares = useMemo(() => {
    const result: Record<string, number> = {};
    if (includedCount === 0) return result;

    if (splitMode === 'equal') {
      const equalShares = calculateEqualSplit(totalAmount, includedCount);
      includedParticipants.forEach((p, i) => { result[p.id] = equalShares[i]; });
    } else if (splitMode === 'percent') {
      const percents = includedParticipants.map(p => p.percentageShare || 0);
      const sum = percents.reduce((a, b) => a + b, 0);
      if (Math.abs(sum - 100) < 0.01) {
        try {
          const percentShares = calculatePercentSplit(totalAmount, percents);
          includedParticipants.forEach((p, i) => { result[p.id] = percentShares[i]; });
        } catch (e) {}
      } else {
        // If not exactly 100%, just estimate based on what is typed for display, but it won't be final
        includedParticipants.forEach(p => {
          result[p.id] = ((p.percentageShare || 0) / 100) * totalAmount;
        });
      }
    } else if (splitMode === 'exact') {
      includedParticipants.forEach(p => { result[p.id] = p.exactAmount || 0; });
    } else if (splitMode === 'shares') {
      // Shares default to 1 each, so switching to this mode starts from an
      // even split rather than everyone at zero.
      const units = includedParticipants.map(p => p.shareUnits ?? 1);
      if (units.reduce((a, b) => a + b, 0) > 0) {
        try {
          const sharesByUnits = calculateSharesSplit(totalAmount, units);
          includedParticipants.forEach((p, i) => { result[p.id] = sharesByUnits[i]; });
        } catch (e) {}
      } else {
        includedParticipants.forEach(p => { result[p.id] = 0; });
      }
    }
    return result;
  }, [participants, splitMode, totalAmount, includedCount]);

  /**
   * Whether the split can be posted, and if not, exactly what is wrong.
   * Names the discrepancy rather than merely refusing (spec §30 principle 3).
   * Also checks the amount: a NaN total must not read as valid.
   */
  const baseValidation = useMemo((): { valid: boolean; problem: string | null } => {
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
      return { valid: false, problem: 'Enter an amount before splitting it.' };
    }
    if (includedCount === 0) {
      return { valid: false, problem: 'Include at least one person in the split.' };
    }
    if (includedParticipants.some(p =>
      (p.percentageShare ?? 0) < 0 || (p.exactAmount ?? 0) < 0 || (p.shareUnits ?? 1) < 0 || (shares[p.id] ?? 0) < 0)) {
      return { valid: false, problem: 'Amounts and shares cannot be negative.' };
    }

    // Contributions have to account for the whole expense, exactly as the
    // shares do (§4.1). The database enforces this too — this states the
    // difference so the user does not have to work it out from a refusal.
    if (payers.length > 1) {
      const contributed = payers.reduce((acc, p) => acc + (p.amount || 0), 0);
      const gap = totalAmount - contributed;
      if (Math.abs(gap) > 0.005) {
        return {
          valid: false,
          problem: gap > 0
            ? `${formatINR(gap)} of the bill is unaccounted for — the payers put in ${formatINR(contributed)} of ${formatINR(totalAmount)}.`
            : `The payers put in ${formatINR(contributed)}, which is ${formatINR(Math.abs(gap))} more than the ${formatINR(totalAmount)} bill.`,
        };
      }
    }

    if (splitMode === 'equal') {
      return { valid: true, problem: null };
    }

    if (splitMode === 'percent') {
      const sum = includedParticipants.reduce((acc, p) => acc + (p.percentageShare || 0), 0);
      const shortfall = 100 - sum;
      if (Math.abs(shortfall) < 0.01) return { valid: true, problem: null };
      return {
        valid: false,
        problem: shortfall > 0
          ? `${shortfall.toFixed(2)}% left to allocate — the shares total ${sum.toFixed(2)}%, not 100%.`
          : `${Math.abs(shortfall).toFixed(2)}% over — the shares total ${sum.toFixed(2)}%, not 100%.`,
      };
    }

    if (splitMode === 'shares') {
      const totalUnits = includedParticipants.reduce((acc, p) => acc + (p.shareUnits ?? 1), 0);
      if (totalUnits > 0) return { valid: true, problem: null };
      return {
        valid: false,
        problem: 'Give at least one person a share — everyone is currently on zero.',
      };
    }

    if (splitMode === 'exact') {
      const exacts = includedParticipants.map(p => p.exactAmount || 0);
      if (validateExactSplit(totalAmount, exacts)) return { valid: true, problem: null };
      const sum = exacts.reduce((acc, v) => acc + v, 0);
      const shortfall = totalAmount - sum;
      return {
        valid: false,
        problem: shortfall > 0
          ? `${formatINR(shortfall)} left to allocate — the shares total ${formatINR(sum)} of ${formatINR(totalAmount)}.`
          : `${formatINR(Math.abs(shortfall))} over — the shares total ${formatINR(sum)} of ${formatINR(totalAmount)}.`,
      };
    }

    return { valid: false, problem: null };
  }, [participants, splitMode, totalAmount, includedCount, payers, shares]);

  /**
   * Outside a group, you can only record an expense you are actually on:
   * you paid something, or you owe a share (mirrors migration 0069). Checked
   * only once the split itself adds up. Groups keep their own rule.
   */
  const validation = useMemo((): { valid: boolean; problem: string | null } => {
    if (!baseValidation.valid || groupId) return baseValidation;

    const youPaid = payers.length > 1
      ? payers.some(p => p.isYou && (p.amount || 0) > 0)
      : !!payer.isYou;
    const you = includedParticipants.find(p => p.isYou);
    const yourShare = you ? (shares[you.id] || 0) : 0;

    if (!youPaid && yourShare <= 0) {
      const payerFirstName = (payer.name || '').split(' ')[0] || 'the person who paid';
      return {
        valid: false,
        problem: `You're not part of this expense. Add it only if you paid or owe a share — or ask ${payerFirstName} to add it.`,
      };
    }
    return baseValidation;
  }, [baseValidation, groupId, payers, payer, includedParticipants, shares]);

  return {
    totalAmount,
    includedParticipants,
    includedCount,
    shares,
    baseValidation,
    validation,
    isValidSplit: validation.valid,
  };
}
