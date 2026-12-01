import { useState, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { supabase } from '../lib/supabase';
import { recordPushStatus } from '../lib/pushStatus';
import { REMINDER_DATA_KIND, REMINDER_TAP_ROUTE } from '../lib/sprout/habits';

// Setup notification behavior when app is foregrounded
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

// Tapping a notification should land somewhere useful: a reminder opens the
// Reminders screen; anything else (new expense, settlement, nudge) opens the
// Activity feed, which already lists them. Each tap is handled once even if
// both the live listener and the cold-start read see it.
let lastHandledNotificationId: string | null = null;
function openFromNotification(response: Notifications.NotificationResponse) {
  try {
    const id = response.notification.request.identifier;
    if (id && id === lastHandledNotificationId) return;
    lastHandledNotificationId = id ?? null;
    const data = (response.notification.request.content.data ?? {}) as Record<string, unknown>;
    if (data.kind === REMINDER_DATA_KIND) {
      // The 10 PM reminder: land on Add expense, not the default screen.
      router.push(REMINDER_TAP_ROUTE as any);
      return;
    }
    router.push((data.reminderId ? '/reminders' : '/activity') as any);
  } catch {
    // Navigation not ready or malformed payload: opening the app is enough.
  }
}

export function usePushNotifications(userId?: string) {
  const [expoPushToken, setExpoPushToken] = useState<string>('');
  const [notification, setNotification] = useState<Notifications.Notification | undefined>(undefined);
  const notificationListener = useRef<any>(null);
  const responseListener = useRef<any>(null);

  useEffect(() => {
    if (!userId) return;

    // Runs on every launch for an onboarded user: re-reads the permission and
    // refreshes the saved token (tokens can change), or clears it if the user
    // has since turned notifications off. Never prompts and never throws.
    (async () => {
      try {
        const result = await registerForPushNotificationsAsync();
        if (result.kind === 'token') {
          setExpoPushToken(result.token);
          const { error } = await supabase
            .from('users')
            .update({ push_token: result.token })
            .eq('id', userId);
          if (error) {
            console.error('Failed to update push token in DB:', error);
            await recordPushStatus('error', `save failed: ${error.message}`);
          } else {
            await recordPushStatus('registered');
          }
        } else if (result.kind === 'revoked') {
          // Permission was turned off in phone settings: stop pushing to a dead token.
          const { error } = await supabase.from('users').update({ push_token: null }).eq('id', userId);
          if (error) console.error('Failed to clear push token in DB:', error);
          await recordPushStatus('revoked');
        } else if (result.kind === 'error') {
          await recordPushStatus('error', result.error);
        } else {
          // Never asked (or simulator): nothing to do. Asking happens in onboarding.
          await recordPushStatus('no-permission');
        }
      } catch (err) {
        console.error('Error saving push token:', err);
        await recordPushStatus('error', err);
      }
    })();

    notificationListener.current = Notifications.addNotificationReceivedListener(notification => {
      setNotification(notification);
    });

    responseListener.current = Notifications.addNotificationResponseReceivedListener(response => {
      openFromNotification(response);
    });

    // App was closed when the notification was tapped: the listener above did
    // not exist yet, so read the tap that launched the app (once per process).
    Notifications.getLastNotificationResponseAsync()
      .then(response => { if (response) openFromNotification(response); })
      .catch(() => {});

    return () => {
      if (notificationListener.current) {
        notificationListener.current.remove();
      }
      if (responseListener.current) {
        responseListener.current.remove();
      }
    };
  }, [userId]);

  return {
    expoPushToken,
    notification,
  };
}

type RegisterResult =
  | { kind: 'token'; token: string }
  /** Permission was denied (the user turned it off, or refused it). */
  | { kind: 'revoked' }
  /** Not granted yet, or not a physical device. We never prompt from here. */
  | { kind: 'none' }
  | { kind: 'error'; error: unknown };

async function registerForPushNotificationsAsync(): Promise<RegisterResult> {
  if (!Device.isDevice) {
    console.log('Must use physical device for Push Notifications');
    return { kind: 'none' };
  }

  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'default',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#004c22',
      });
    }

    // Read only. The OS prompt belongs to onboarding/permissions and the
    // settle-up reminder moment, never to a cold start.
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) {
      if (perm.status === 'denied') return { kind: 'revoked' };
      return { kind: 'none' };
    }

    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
    // Without FCM credentials in the Android build this throws; it is caught
    // below, logged and recorded (see docs/PUSH_SETUP.md).
    const token = projectId
      ? (await Notifications.getExpoPushTokenAsync({ projectId })).data
      : (await Notifications.getExpoPushTokenAsync()).data;
    return { kind: 'token', token };
  } catch (e) {
    console.error('Error getting push token:', e);
    return { kind: 'error', error: e };
  }
}
