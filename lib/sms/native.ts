import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import type { RawSms } from './types';

/**
 * Typed handle on the Android module that reads bank and UPI debit messages
 * (modules/kinlo-sms). It exists only in builds that include the module, so
 * every SMS entry point asks isSmsCaptureAvailable() first: on an old APK, on
 * iOS, or in a build made without the SMS permission, nothing SMS-related is
 * shown, and an OTA can never put a button on screen that does nothing.
 */

interface KinloSmsModule {
  /** True when this build's manifest declares READ_SMS (build flag KINLO_SMS=1). */
  isCaptureBuild(): boolean;
  /**
   * Debit messages received after `sinceMs`, newest first, at most `limit`.
   * The native side already dropped everything that is not from a bank sender
   * with a debit word and an amount.
   */
  readPaymentMessages(sinceMs: number, limit: number): Promise<RawSms[]>;
  /** Asks Android to drop READ_SMS when the app next closes (Android 13+). Returns false where unsupported. */
  revokePermissionOnClose(): boolean;
}

function nativeModule(): KinloSmsModule | null {
  if (Platform.OS !== 'android') return null;
  try {
    return requireOptionalNativeModule<KinloSmsModule>('KinloSms');
  } catch {
    return null;
  }
}

export function isSmsCaptureAvailable(): boolean {
  const m = nativeModule();
  try {
    return !!m && m.isCaptureBuild();
  } catch {
    return false;
  }
}

export async function readPaymentMessages(sinceMs: number, limit = 400): Promise<RawSms[]> {
  const m = nativeModule();
  if (!m) return [];
  return m.readPaymentMessages(sinceMs, limit);
}

export function revokeSmsPermissionOnClose(): boolean {
  const m = nativeModule();
  try {
    return !!m && m.revokePermissionOnClose();
  } catch {
    return false;
  }
}
