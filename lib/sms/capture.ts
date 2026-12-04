import { PermissionsAndroid, Platform } from 'react-native';
import { isSmsCaptureAvailable, readPaymentMessages, revokeSmsPermissionOnClose } from './native';
import { parsePaymentSmsList } from './parse';
import { dedupePayments } from './dedupe';
import { addScanned } from './storeCore';
import { autoAddNew } from './actions';
import {
  clearSmsData,
  getCheckpoint,
  getConsent,
  loadSmsState,
  saveSmsState,
  setCheckpoint,
  setConsent,
} from './store';

/**
 * Turning capture on, reading, and turning it off.
 *
 * Consent is recorded ONLY by enableCapture(), which the "Agree and continue"
 * button calls. Closing the sheet, going back or swiping it away never reaches
 * here. Message text is parsed in memory and dropped; only parsed suggestions
 * are stored (on this phone).
 */

export type PermissionOutcome = 'granted' | 'denied' | 'blocked';

/** First scan looks back a week; later scans start from the last checkpoint. */
const FIRST_SCAN_DAYS = 7;
/** Re-read a minute before the checkpoint: de-dup by hash makes the overlap harmless. */
const SLACK_MS = 60_000;

export async function hasSmsPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    return await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_SMS);
  } catch {
    return false;
  }
}

export async function requestSmsPermission(): Promise<PermissionOutcome> {
  try {
    const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_SMS);
    if (r === PermissionsAndroid.RESULTS.GRANTED) return 'granted';
    if (r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) return 'blocked';
    return 'denied';
  } catch {
    return 'denied';
  }
}

/** 'unavailable' hides all SMS UI. 'needs_permission': agreed earlier but Android permission is gone. */
export type CaptureStatus = 'unavailable' | 'off' | 'on' | 'needs_permission';

export async function captureStatus(uid: string): Promise<CaptureStatus> {
  if (!isSmsCaptureAvailable()) return 'unavailable';
  if (!(await getConsent(uid))) return 'off';
  return (await hasSmsPermission()) ? 'on' : 'needs_permission';
}

/** Reads new payments and adds them to the waiting list. Returns how many are new. Never throws. */
let scanning: Promise<number> | null = null;
export function scanNow(uid: string, now: number = Date.now()): Promise<number> {
  // One scan at a time: overlapping scans would read and write the same stored list.
  if (!scanning) scanning = runScan(uid, now).finally(() => { scanning = null; });
  return scanning;
}

async function runScan(uid: string, now: number): Promise<number> {
  try {
    if ((await captureStatus(uid)) !== 'on') return 0;
    const checkpoint = await getCheckpoint(uid);
    const since = checkpoint != null ? checkpoint - SLACK_MS : now - FIRST_SCAN_DAYS * 86_400_000;
    const raw = await readPaymentMessages(since, 1000);
    const parsed = dedupePayments(parsePaymentSmsList(raw));
    const state = await loadSmsState(uid, now);
    const { state: next, added } = addScanned(state, parsed, now);
    await saveSmsState(uid, next);
    await setCheckpoint(uid, now);
    await autoAddNew(uid);
    return added;
  } catch {
    return 0;
  }
}

/** The "Agree and continue" action: record consent, ask Android, and scan if allowed. */
export async function enableCapture(uid: string, via: 'short' | 'full'): Promise<PermissionOutcome> {
  await setConsent(uid, via);
  const outcome = (await hasSmsPermission()) ? 'granted' : await requestSmsPermission();
  if (outcome === 'granted') await scanNow(uid);
  return outcome;
}

/** Turning off: forget everything kept on the phone and ask Android to take the permission back. */
export async function disableCapture(uid: string): Promise<boolean> {
  await clearSmsData(uid);
  return revokeSmsPermissionOnClose();
}
