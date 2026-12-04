import AsyncStorage from '@react-native-async-storage/async-storage';
import { markDataChanged } from './dataFreshness';
import { SPLIT_NUDGE_VISITS } from './splitPrefsCore';

/**
 * Stored per user on this phone: whether the budget counts the user's share of
 * split bills (off unless turned on), and how many times the nudge has shown.
 */
const countKey = (uid: string) => `kinlo.budget.countSplits.v1.${uid}`;
const nudgeKey = (uid: string) => `kinlo.budget.countSplitsNudge.v1.${uid}`;

export async function getCountSplits(uid: string | null | undefined): Promise<boolean> {
  if (!uid) return false;
  try {
    return (await AsyncStorage.getItem(countKey(uid))) === '1';
  } catch {
    return false;
  }
}

export async function setCountSplits(uid: string, on: boolean): Promise<void> {
  await AsyncStorage.setItem(countKey(uid), on ? '1' : '0');
  markDataChanged();
}

export async function getSplitNudgeShown(uid: string): Promise<number> {
  try {
    return Number(await AsyncStorage.getItem(nudgeKey(uid))) || 0;
  } catch {
    return 0;
  }
}

/** One more visit with the nudge on screen. */
export async function bumpSplitNudge(uid: string): Promise<void> {
  const n = await getSplitNudgeShown(uid);
  await AsyncStorage.setItem(nudgeKey(uid), String(n + 1)).catch(() => {});
}

/** The person closed it or opened the setting: do not show it again. */
export async function endSplitNudge(uid: string): Promise<void> {
  await AsyncStorage.setItem(nudgeKey(uid), String(SPLIT_NUDGE_VISITS)).catch(() => {});
}
