/**
 * Pure rules for the "Count my share of splits" setting (no storage, no React).
 * Off by default: the budget and Personal Spending count personal expenses only.
 * On: the user's own share of split bills counts too.
 */

/** How many visits to Personal Spending show the small nudge pointing at the setting. */
export const SPLIT_NUDGE_VISITS = 4;

/** Drops split shares when the setting is off. The input is not changed. */
export function applySplitSetting<T extends { kind: string }>(spends: readonly T[], countSplits: boolean): T[] {
  return countSplits ? [...spends] : spends.filter((s) => s.kind !== 'split');
}

/** The nudge shows for the first few visits, and never once the setting is on. */
export function shouldShowSplitNudge(visitsShown: number, countSplits: boolean): boolean {
  if (countSplits) return false;
  const seen = Number.isFinite(visitsShown) ? Math.max(0, Math.floor(visitsShown)) : 0;
  return seen < SPLIT_NUDGE_VISITS;
}
