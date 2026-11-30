/**
 * Opt-in streak reminder (owner decision 30 Nov 2026): OFF by default, one
 * local notification at 20:00 IST, only on the last day a run of 2+ days can
 * be kept. Local only (expo-notifications, already installed, so no native
 * change and OTA stays safe). No server, no push token. Every call fails soft.
 *
 * One fixed identifier, so each sync replaces the previous schedule.
 */
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { ensureReminderPermission } from '../personalReminders';
import { nextReminderAt, reminderBody } from './habits';
import { streakInfo, type SproutCounts } from './model';
import { getHidden } from './prefs';

const KEY = '@kinlo/sprout/streakReminder';
const NOTIFICATION_ID = 'sprout-streak';
const CHANNEL_ID = 'reminders'; // created by ensureReminderPermission

/** Default false: the reminder is opt-in. Device-wide, like Show Sprout. */
export async function getStreakReminderOn(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEY)) === '1';
  } catch {
    return false;
  }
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
    if (!(await getStreakReminderOn()) || (await getHidden())) {
      await cancelStreakReminder();
      return;
    }
    const at = nextReminderAt(counts, now);
    await cancelStreakReminder();
    if (!at) return;
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted && perm.ios?.status !== Notifications.IosAuthorizationStatus.PROVISIONAL) return;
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
