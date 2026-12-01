import AsyncStorage from '@react-native-async-storage/async-storage';

export const LAST_USED_KEY = 'kinlo.expenseLastUsed.v1';
export type RecentFriend = { id: string; name: string; image?: string; initials?: string };
export type LastUsedRecipients =
  | { kind: 'group'; groupId: string }
  | { kind: 'friends'; friends: RecentFriend[] };
type Stored = { v: 1; userId: string; savedAt: string; recipients: LastUsedRecipients };

const MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000;
const MAX_FRIENDS = 10;

/** Remembers only who an expense was shared with (never amounts or text). Never throws. */
export async function saveLastUsedRecipients(userId: string, recipients: LastUsedRecipients): Promise<void> {
  try {
    if (!userId) return;
    let clean: LastUsedRecipients;
    if (recipients.kind === 'group') {
      if (!recipients.groupId) return;
      clean = { kind: 'group', groupId: recipients.groupId };
    } else {
      const friends = recipients.friends
        .filter((f) => f && f.id && f.id !== 'you' && f.id !== userId)
        .slice(0, MAX_FRIENDS)
        .map((f) => ({ id: f.id, name: f.name, image: f.image, initials: f.initials }));
      if (friends.length === 0) return;
      clean = { kind: 'friends', friends };
    }
    const stored: Stored = { v: 1, userId, savedAt: new Date().toISOString(), recipients: clean };
    await AsyncStorage.setItem(LAST_USED_KEY, JSON.stringify(stored));
  } catch (e) {
    console.warn('saveLastUsedRecipients failed', e);
  }
}

export async function loadLastUsedRecipients(userId: string): Promise<LastUsedRecipients | null> {
  try {
    if (!userId) return null;
    const raw = await AsyncStorage.getItem(LAST_USED_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Stored;
    if (!s || s.v !== 1 || s.userId !== userId) return null;
    const age = Date.now() - new Date(s.savedAt).getTime();
    if (!Number.isFinite(age) || age > MAX_AGE_MS) return null;
    const r = s.recipients;
    if (r?.kind === 'group') {
      return typeof r.groupId === 'string' && r.groupId ? { kind: 'group', groupId: r.groupId } : null;
    }
    if (r?.kind === 'friends') {
      if (!Array.isArray(r.friends) || r.friends.length === 0) return null;
      if (!r.friends.every((f) => f && typeof f === 'object' && typeof f.id === 'string' && f.id)) return null;
      return { kind: 'friends', friends: r.friends };
    }
    return null;
  } catch {
    return null;
  }
}
