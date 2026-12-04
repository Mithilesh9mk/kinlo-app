import AsyncStorage from '@react-native-async-storage/async-storage';
import { AutoState, emptyAuto, pruneAuto, turnAutoOff } from './autoCore';
import {
  PayeeCategories,
  SmsState,
  emptyState,
  pruneState,
} from './storeCore';

/**
 * On-phone storage for SMS suggestions, keyed by user id so another account
 * on the same phone never sees them. Nothing here is ever sent to a server and
 * no message text is ever written (only parsed suggestions).
 */

export const CONSENT_VERSION = 1;

const key = {
  consent: (uid: string) => `kinlo.sms.consent.v1.${uid}`,
  checkpoint: (uid: string) => `kinlo.sms.checkpoint.${uid}`,
  state: (uid: string) => `kinlo.sms.suggestions.v1.${uid}`,
  payees: (uid: string) => `kinlo.sms.payeeCategory.${uid}`,
  offerHiddenUntil: (uid: string) => `kinlo.sms.offerHiddenUntil.${uid}`,
  auto: (uid: string) => `kinlo.sms.autoAdd.v1.${uid}`,
  autoSeen: (uid: string) => `kinlo.sms.autoSeen.${uid}`,
};

export interface ConsentRecord {
  version: number;
  /** ISO time the user tapped "Agree and continue". */
  at: string;
  /** Which view the Agree button was on. */
  via: 'short' | 'full';
}

async function readJson<T>(k: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(k);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function writeJson(k: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(k, JSON.stringify(value));
  } catch (e) {
    console.warn('SMS store write failed', e);
  }
}

export async function loadSmsState(uid: string, now: number = Date.now()): Promise<SmsState> {
  const stored = await readJson<SmsState>(key.state(uid));
  if (!stored || !Array.isArray(stored.suggestions)) return emptyState();
  return pruneState(stored, now);
}

export function saveSmsState(uid: string, state: SmsState): Promise<void> {
  return writeJson(key.state(uid), state);
}

export async function getConsent(uid: string): Promise<ConsentRecord | null> {
  const c = await readJson<ConsentRecord>(key.consent(uid));
  // A newer disclosure text means the old consent no longer counts.
  return c && c.version === CONSENT_VERSION ? c : null;
}

export function setConsent(uid: string, via: 'short' | 'full'): Promise<void> {
  const record: ConsentRecord = { version: CONSENT_VERSION, at: new Date().toISOString(), via };
  return writeJson(key.consent(uid), record);
}

export async function getCheckpoint(uid: string): Promise<number | null> {
  const v = await readJson<{ at: number }>(key.checkpoint(uid));
  return v && Number.isFinite(v.at) ? v.at : null;
}

export function setCheckpoint(uid: string, at: number): Promise<void> {
  return writeJson(key.checkpoint(uid), { at });
}

export async function loadPayeeCategories(uid: string): Promise<PayeeCategories> {
  return (await readJson<PayeeCategories>(key.payees(uid))) ?? {};
}

export function savePayeeCategories(uid: string, map: PayeeCategories): Promise<void> {
  return writeJson(key.payees(uid), map);
}

/** "Not now" on the offer card hides it for 30 days. */
export async function isOfferHidden(uid: string, now: number = Date.now()): Promise<boolean> {
  const v = await readJson<{ until: number }>(key.offerHiddenUntil(uid));
  return !!v && now < v.until;
}

export function hideOffer(uid: string, now: number = Date.now()): Promise<void> {
  return writeJson(key.offerHiddenUntil(uid), { until: now + 30 * 86_400_000 });
}

export async function loadAuto(uid: string, now: number = Date.now()): Promise<AutoState> {
  const stored = await readJson<AutoState>(key.auto(uid));
  if (!stored || !Array.isArray(stored.items)) return emptyAuto();
  return pruneAuto(stored, now);
}

/** ms of the last time the user saw the "Kinlo added N payments" line. */
export async function getAutoSeen(uid: string): Promise<number> {
  const v = await readJson<{ at: number }>(key.autoSeen(uid));
  return v && Number.isFinite(v.at) ? v.at : 0;
}

export function setAutoSeen(uid: string, at: number): Promise<void> {
  return writeJson(key.autoSeen(uid), { at });
}

export function saveAuto(uid: string, state: AutoState): Promise<void> {
  return writeJson(key.auto(uid), state);
}

/**
 * Turning capture off: forgets waiting suggestions, the checkpoint, the payee memory
 * and the consent. The offer-hidden marker stays so the card does not nag.
 */
export async function clearSmsData(uid: string): Promise<void> {
  // Auto-add goes off with capture, but the list of what it added stays so the user can still review and remove those.
  try {
    await saveAuto(uid, turnAutoOff(await loadAuto(uid)));
    // Keep what was already handled (added or skipped), so payments the user
    // removed or added do not come back as suggestions when capture is turned on again.
    const state = await loadSmsState(uid);
    await saveSmsState(uid, { suggestions: state.suggestions.filter((s) => s.state !== 'waiting'), splitAttempt: null });
    await AsyncStorage.multiRemove([key.checkpoint(uid), key.payees(uid), key.consent(uid)]);
  } catch (e) {
    console.warn('SMS store clear failed', e);
  }
}
