import { supabase } from './supabase';
import { getCurrentUserId } from './currentUser';
import { markDataChanged } from './dataFreshness';
import { withOfflineFallback } from './offlineCache';
import { categoryMeta } from './categories';
import { getCountSplits } from './splitPrefs';
import { applySplitSetting } from './splitPrefsCore';
import {
  BudgetNumbers,
  BudgetSpend,
  clampStartDay,
  computeBudget,
  isValidBudgetAmount,
  istDayNumber,
  lastPeriodSpend,
  periodFor,
  previousPeriodFor,
} from './budget';

/**
 * Data access for the monthly budget (supabase/migrations/0076). The maths is
 * in lib/budget.ts; this file only reads and writes rows and gathers the
 * spends that count.
 *
 * What counts: the user's confirmed personal expenses, plus the user's OWN
 * share of split expenses only when "Count my share of splits" is on in
 * Personal Spending settings (off by default, lib/splitPrefs.ts). Settlements
 * and voided rows never count. The offline copy keeps every row; the setting is
 * applied on the way out, so turning it on or off shows at once.
 */

export interface UserBudget {
  monthlyAmount: number;
  startDay: number;
}

/** One counted expense, shaped for both the maths and the "This month" list. */
export interface CountedSpend extends BudgetSpend {
  id: string;
  label: string;
  kind: 'personal' | 'split';
  /** Category key ('other' when the row has none). Feeds categoryTotals(). */
  category: string;
}

export interface BudgetSnapshot {
  budget: UserBudget | null;
  /** Counted spends from the start of the previous period, newest first. */
  spends: CountedSpend[];
}

/** Today's numbers, or null when there is no (valid) budget. */
export function budgetNumbersFor(snapshot: BudgetSnapshot, now: Date = new Date()): BudgetNumbers | null {
  if (!snapshot.budget) return null;
  return computeBudget({
    monthly: snapshot.budget.monthlyAmount,
    startDay: snapshot.budget.startDay,
    now,
    spends: snapshot.spends,
  });
}

/** "Last month you spent" for the setup screen, for a given start day. */
export function lastPeriodSpendFor(spends: BudgetSpend[], startDay: number, now: Date = new Date()): number {
  return lastPeriodSpend({ startDay, now, spends });
}

/** Counted spend so far in the current period, for the setup preview. */
export function spentSoFarFor(spends: BudgetSpend[], startDay: number, now: Date = new Date()): number {
  const today = istDayNumber(now);
  const period = periodFor(today, startDay);
  let total = 0;
  for (const s of spends) {
    const day = istDayNumber(s.at);
    if (day >= period.startDay && day <= period.endDay && Number(s.amount) > 0) total += Number(s.amount);
  }
  return total;
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

async function fetchBudgetRow(userId: string): Promise<UserBudget | null> {
  const { data, error } = await supabase
    .from('user_budgets')
    .select('monthly_amount, month_start_day')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const monthlyAmount = Number(data.monthly_amount);
  if (!isValidBudgetAmount(monthlyAmount)) return null;
  return { monthlyAmount, startDay: clampStartDay(Number(data.month_start_day)) };
}

/** Creates or replaces the user's budget. Applies to the current month at once. */
export async function saveBudget(monthlyAmount: number, startDay: number): Promise<void> {
  if (!isValidBudgetAmount(monthlyAmount)) throw new Error('Enter an amount above ₹0');
  const userId = await getCurrentUserId();
  if (!userId) throw new Error('Not signed in');
  const { error } = await supabase.from('user_budgets').upsert(
    {
      user_id: userId,
      monthly_amount: Math.round(monthlyAmount * 100) / 100,
      month_start_day: clampStartDay(startDay),
    },
    { onConflict: 'user_id' },
  );
  markDataChanged();
  if (error) throw error;
}

/** Removes the budget. Expenses are untouched. */
export async function removeBudget(): Promise<void> {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error('Not signed in');
  const { error } = await supabase.from('user_budgets').delete().eq('user_id', userId);
  markDataChanged();
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Spends
// ---------------------------------------------------------------------------

/**
 * Counted spends from `sinceIso` on: confirmed personal expenses and the
 * user's own split shares. Same rules as lib/analytics.ts: settlements and
 * voided rows out, personal bucketed by occurred_at, split by created_at.
 */
async function fetchCountedSpends(userId: string, sinceIso: string): Promise<CountedSpend[]> {
  const [{ data: txs, error: txError }, { data: personalRows, error: personalError }] = await Promise.all([
    supabase
      .from('transactions')
      .select('id, description, category, created_at, status, type, transaction_splits (user_id, share_amount)')
      .gte('created_at', sinceIso),
    supabase
      .from('personal_transactions')
      .select('id, amount, merchant, description, category, occurred_at')
      .eq('status', 'confirmed')
      .gte('occurred_at', sinceIso),
  ]);
  if (txError) throw txError;
  if (personalError) throw personalError;

  const out: CountedSpend[] = [];

  for (const t of txs ?? []) {
    if ((t as any).type === 'settlement' || (t as any).status === 'voided') continue;
    const mine = ((t as any).transaction_splits || []).find((s: any) => s.user_id === userId);
    const share = Number(mine?.share_amount) || 0;
    if (share <= 0) continue;
    out.push({
      id: `s-${(t as any).id}`,
      at: (t as any).created_at,
      amount: share,
      label: (t as any).description || categoryMeta((t as any).category || 'other').name,
      kind: 'split',
      category: (t as any).category || 'other',
    });
  }

  for (const r of personalRows ?? []) {
    const amount = Number((r as any).amount) || 0;
    if (amount <= 0) continue;
    out.push({
      id: `p-${(r as any).id}`,
      at: (r as any).occurred_at,
      amount,
      label: (r as any).merchant || (r as any).description || categoryMeta((r as any).category || 'other').name,
      kind: 'personal',
      category: (r as any).category || 'other',
    });
  }

  out.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  return out;
}

/** Start of the previous budget period, as an ISO instant (IST midnight), minus a day of slack. */
function sinceForPrevious(startDay: number, now: Date): string {
  const prev = previousPeriodFor(istDayNumber(now), startDay);
  // IST midnight of prev.startDay, then one day earlier for time zone slack.
  const ms = (prev.startDay - 1) * 86_400_000 - 19_800_000;
  return new Date(ms).toISOString();
}

/**
 * Budget row plus the spends needed for today's numbers and "last month".
 * Falls back to the last good copy when offline (`cachedAt` set), the same
 * way Home and Statement do. Returns budget null when none is set.
 */
export async function loadBudgetSnapshot(): Promise<{ snapshot: BudgetSnapshot; cachedAt: string | null }> {
  const userId = await getCurrentUserId();
  if (!userId) return { snapshot: { budget: null, spends: [] }, cachedAt: null };

  const { data, cachedAt } = await withOfflineFallback<BudgetSnapshot>(`budget.${userId}`, async () => {
    const budget = await fetchBudgetRow(userId);
    if (!budget) return { budget: null, spends: [] };
    const spends = await fetchCountedSpends(userId, sinceForPrevious(budget.startDay, new Date()));
    return { budget, spends };
  });
  const countSplits = await getCountSplits(userId);
  return { snapshot: { ...data, spends: applySplitSetting(data.spends, countSplits) }, cachedAt };
}

/** The saved budget row only (no spends), or null. Throws when the read fails. */
export async function loadCurrentBudget(): Promise<UserBudget | null> {
  const userId = await getCurrentUserId();
  if (!userId) return null;
  return fetchBudgetRow(userId);
}

/**
 * Spends for the setup screen: 65 days back, enough to cover the previous
 * period whatever start day the user picks (last month's total, mid-month preview).
 */
export async function loadSpendsForSetup(): Promise<CountedSpend[]> {
  const userId = await getCurrentUserId();
  if (!userId) return [];
  const [spends, countSplits] = await Promise.all([
    fetchCountedSpends(userId, new Date(Date.now() - 65 * 86_400_000).toISOString()),
    getCountSplits(userId),
  ]);
  return applySplitSetting(spends, countSplits);
}
