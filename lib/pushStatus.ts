/**
 * Last push registration outcome, kept on the device so a silent failure (for
 * example no FCM credentials in the Android build, which makes
 * getExpoPushTokenAsync throw) can be seen later instead of only living in a
 * console nobody reads. Non-fatal: every call fails soft and never throws.
 * See docs/PUSH_SETUP.md.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = '@kinlo/push/status';

export interface PushStatus {
  /** ISO time of the attempt. */
  at: string;
  /** registered = token saved; no-permission / revoked = nothing to register; error = token fetch or save failed. */
  state: 'registered' | 'no-permission' | 'revoked' | 'error';
  /** Short reason for 'error'. */
  detail?: string;
}

export async function recordPushStatus(state: PushStatus['state'], detail?: unknown): Promise<void> {
  try {
    const msg = detail == null ? undefined : String((detail as any)?.message ?? detail).slice(0, 300);
    const value: PushStatus = { at: new Date().toISOString(), state, ...(msg ? { detail: msg } : {}) };
    await AsyncStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    /* diagnostics only */
  }
}

export async function getPushStatus(): Promise<PushStatus | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as PushStatus) : null;
  } catch {
    return null;
  }
}
