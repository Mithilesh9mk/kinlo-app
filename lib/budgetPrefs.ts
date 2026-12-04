import AsyncStorage from '@react-native-async-storage/async-storage';
import type { CountedSpend } from './budgets';

/**
 * Whether the user's share of split expenses counts in Personal Spending and
 * the monthly budget. Off by default. Kept on the device. A small hint about
 * it shows a few times, then the switch lives only in the settings popup.
 */
const INCLUDE_KEY = 'kinlo.budget.includeSplits.v1';
const NUDGE_KEY = 'kinlo.budget.splitHint.v1';

/** How many times the hint is shown before it goes away for good. */
export const SPLIT_HINT_MAX_SHOWS = 4;

/** Pure: should the hint show, given the times shown so far and the current setting. */
export function shouldShowSplitHint(shown: number, includeSplits: boolean): boolean {
  return !includeSplits && Number.isFinite(shown) && shown < SPLIT_HINT_MAX_SHOWS;
}

/** Pure: the spends that count, with split shares dropped when the setting is off. */
export function applySplitPref<T extends Pick<CountedSpend, 'kind'>>(spends: T[], includeSplits: boolean): T[] {
  return includeSplits ? spends : spends.filter((s) => s.kind !== 'split');
}

export async function getIncludeSplits(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(INCLUDE_KEY)) === '1';
  } catch {
    return false;
  }
}

export async function setIncludeSplits(on: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(INCLUDE_KEY, on ? '1' : '0');
  } catch {
    // Not saved: the switch reads as off next time. Nothing else depends on it.
  }
}

export async function getSplitHintShown(): Promise<number> {
  try {
    const n = Number(await AsyncStorage.getItem(NUDGE_KEY));
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return SPLIT_HINT_MAX_SHOWS;
  }
}

export async function setSplitHintShown(n: number): Promise<void> {
  try {
    await AsyncStorage.setItem(NUDGE_KEY, String(n));
  } catch {
    // Worst case the hint shows once more.
  }
}
