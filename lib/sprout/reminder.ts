/**
 * Streak reminder (owner decision 30 Nov 2026, revised): ON by default,
 * opt-out under Show Sprout in Profile. One local notification at 22:00 IST,
 * only on the last day a run of 2+ days can be kept. Local only
 * (expo-notifications, already installed, so no native change and OTA stays
 * safe). No server, no push token. Every call fails soft.
 *
 * Permission is never asked on first launch. It is asked once, at a natural
 * moment: right after the user logs something while a run of 2+ days is going
 * (expense success screen), or when they turn the toggle on in Profile. If
 * the user says no, the reminder is switched off and the toggle shows off.
 *
 * One fixed identifier, so each sync replaces the previous schedule.
 */
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { ensureReminderPermission } from '../personalReminders';
import { REMINDER_MIN_STREAK, nextReminderAt, reminderBody } from './habits';
import { streakInfo, type SproutCounts } from './model';
import { getHidden } from './prefs';

const KEY = '@kinlo/sprout/streakReminder';
const ASKED_KEY = '@kinlo/sprout/streakReminderAsked';
const NOTIFICATION_ID = 'sprout-streak';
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
    return (await AsyncStorage.getItem(KEY)) !== '0';
  } catch {
    return true;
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
export async function setStreakReminderOn(on: boolean, counts?: SproutCounts | null): Promise<boolean> {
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
    if (counts) await syncStreakReminder(counts);
    return true;
  } catch {
    return false;
  }
}

/**
 * Re-plan the reminder from the latest counts. Called after each fresh Sprout
 * refresh: a log today pushes the reminder to tomorrow, a broken run clears it.
 */
export async function syncStreakReminder(counts: SproutCounts, now: Date = new Date()): Promise<void> {
  try {
    if (!(await getPref()) || (await getHidden())) {
      await cancelStreakReminder();
      return;
    }
    const at = nextReminderAt(counts, now);
    await cancelStreakReminder();
    if (!at) return;
    if ((await permState()) !== 'granted') return; // never prompts here
    await Notifications.scheduleNotificationAsync({
      identifier: NOTIFICATION_ID,
      content: {
        title: 'Sprout',
        body: reminderBody(streakInfo(counts, now).streakDays),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: at,
        ...(Platform.OS === 'android' ? { channelId: CHANNEL_ID } : {}),
      },
    });
  } catch {
    /* cosmetic feature; ignore */
  }
}

/**
 * Ask for notification permission once, at a natural moment: the reminder is
 * on, a run of 2+ days is going, the phone has not decided yet, and we have
 * not asked before. A "no" turns the reminder off. Then re-plans the reminder.
 * Call right after the user logged something (expense success screen).
 */
export async function maybeAskStreakReminderPermission(counts: SproutCounts, now: Date = new Date()): Promise<void> {
  try {
    if (!(await getPref()) || (await getHidden())) return;
    if (streakInfo(counts, now).streakDays < REMINDER_MIN_STREAK) return;
    if ((await permState()) === 'undetermined' && (await AsyncStorage.getItem(ASKED_KEY)) !== '1') {
      await AsyncStorage.setItem(ASKED_KEY, '1');
      const allowed = await ensureReminderPermission();
      if (!allowed) {
        await AsyncStorage.setItem(KEY, '0');
        await cancelStreakReminder();
        return;
      }
    }
    await syncStreakReminder(counts, now);
  } catch {
    /* cosmetic feature; ignore */
  }
}
