/**
 * Settle-up reminder (owner decision 30 Nov 2026, ethics revision 1 Dec 2026):
 * ON by default, opt-out under its own toggle in Profile ("Settle-up reminder
 * (10 PM)"), separate from Show Sprout. One local notification at 22:00 on the
 * device clock, and ONLY when the user has a real open balance (owes or is
 * owed). A streak at risk is never a reason to notify, and the copy has no
 * streak or loss framing. Local only (expo-notifications, already installed,
 * so no native change and OTA stays safe). No server, no push token. Every
 * call fails soft.
 *
 * Permission is never asked on first launch. It is asked once, at a natural
 * moment: right after the user logs something while a balance is open
 * (expense success screen), or when they turn the toggle on in Profile. If
 * the user says no, the reminder is switched off and the toggle shows off.
 *
 * One fixed identifier, so each sync replaces the previous schedule. Storage
 * keys are unchanged from the streak reminder, so existing choices carry over.
 */
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { ensureReminderPermission } from '../personalReminders';
import { fetchBalances } from '../balances';
import { REMINDER_BODY, REMINDER_DATA_KIND, REMINDER_TITLE, reminderPlan, reminderPrefOn } from './habits';

const KEY = '@kinlo/sprout/streakReminder';
const ASKED_KEY = '@kinlo/sprout/streakReminderAsked';
const NOTIFICATION_ID = 'sprout-streak'; // kept so an already scheduled one is replaced, not duplicated
const CHANNEL_ID = 'reminders'; // created by ensureReminderPermission

type PermState = 'granted' | 'undetermined' | 'denied';

async function permState(): Promise<PermState> {
  try {
    const p = await Notifications.getPermissionsAsync();
    if (p.granted || p.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) return 'granted';
    return p.canAskAgain === false || p.status === 'denied' ? 'denied' : 'undetermined';
  } catch {
    return 'undetermined';
  }
}

/** The stored choice. Default true: on unless the user turned it off. Device-wide, like Show Sprout. */
async function getPref(): Promise<boolean> {
  try {
    return reminderPrefOn(await AsyncStorage.getItem(KEY));
  } catch {
    return true;
  }
}

/**
 * True only when there is a real open balance. Unknown (offline, error) is
 * treated as "no": we never nudge on a guess. The offline cache fallback in
 * fetchBalances still gives the last known balances.
 */
async function hasOpenBalance(): Promise<boolean> {
  try {
    const snap = await fetchBalances();
    return snap.outstanding.length > 0;
  } catch {
    return false;
  }
}

/**
 * What the Profile toggle shows: the stored choice, but off when the phone
 * has blocked Kinlo's notifications (nothing could be delivered).
 */
export async function getStreakReminderOn(): Promise<boolean> {
  if (!(await getPref())) return false;
  return (await permState()) !== 'denied';
}

export async function cancelStreakReminder(): Promise<void> {
  try {
    await Notifications.cancelScheduledNotificationAsync(NOTIFICATION_ID);
  } catch {
    /* ignore */
  }
}

/**
 * Turn the reminder on or off. Turning it on asks for notification permission
 * (only if still undetermined); returns false if it cannot be delivered, and
 * then stays off.
 */
export async function setStreakReminderOn(on: boolean): Promise<boolean> {
  try {
    if (!on) {
      await AsyncStorage.setItem(KEY, '0');
      await cancelStreakReminder();
      return true;
    }
    const allowed = await ensureReminderPermission();
    if (!allowed) {
      await AsyncStorage.setItem(KEY, '0');
      return false;
    }
    await AsyncStorage.setItem(KEY, '1');
    await syncSettleReminder();
    return true;
  } catch {
    return false;
  }
}

/**
 * Re-plan the reminder. Called after each fresh Sprout refresh: settling up
 * clears it, a new open balance schedules it. Does not depend on whether
 * Sprout is shown.
 */
export async function syncSettleReminder(now: Date = new Date()): Promise<void> {
  try {
    const prefOn = await getPref();
    if (!prefOn) {
      await cancelStreakReminder();
      return;
    }
    const permissionGranted = (await permState()) === 'granted'; // never prompts here
    const open = permissionGranted ? await hasOpenBalance() : false;
    const at = reminderPlan({ prefOn, permissionGranted, hasOpenBalance: open, now });
    await cancelStreakReminder();
    if (!at) return;
    await Notifications.scheduleNotificationAsync({
      identifier: NOTIFICATION_ID,
      content: {
        title: REMINDER_TITLE,
        body: REMINDER_BODY,
        data: { kind: REMINDER_DATA_KIND },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: at,
        ...(Platform.OS === 'android' ? { channelId: CHANNEL_ID } : {}),
      },
    });
  } catch {
    /* best effort; ignore */
  }
}

/**
 * Ask for notification permission once, at a natural moment: the reminder is
 * on, a real balance is open, the phone has not decided yet, and we have not
 * asked before. A "no" turns the reminder off. Then re-plans the reminder.
 * Call right after the user logged something (expense success screen).
 */
export async function maybeAskSettleReminderPermission(now: Date = new Date()): Promise<void> {
  try {
    if (!(await getPref())) return;
    if (!(await hasOpenBalance())) return;
    if ((await permState()) === 'undetermined' && (await AsyncStorage.getItem(ASKED_KEY)) !== '1') {
      await AsyncStorage.setItem(ASKED_KEY, '1');
      const allowed = await ensureReminderPermission();
      if (!allowed) {
        await AsyncStorage.setItem(KEY, '0');
        await cancelStreakReminder();
        return;
      }
    }
    await syncSettleReminder(now);
  } catch {
    /* best effort; ignore */
  }
}
