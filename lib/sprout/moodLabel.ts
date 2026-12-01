/**
 * Sprout mood chip copy, cheer-up card copy and the "today" breakdown line.
 * PURE (no React imports), unit-tested with
 * `npx tsx --test tests/sprout-mood-label.test.ts`.
 *
 * Counts only, never amounts. No guilt words: a quiet Sprout is resting, and
 * the copy only invites an expense. The test bans guilt words in every label.
 */
import { QUIET_MOODS, type SproutMood } from './model';
import type { TodayCounts } from './lines';

const LABELS: Record<SproutMood, string> = {
  idle: 'Doing well',
  celebrate: 'Happy',
  curious: 'Curious',
  welcomeBack: 'Glad you are here',
  growing: 'Growing',
  sleepy: 'Sleepy',
  revived: 'Perked up',
  droopy: 'A little sleepy',
  sad: 'A bit sad',
  proud: 'Feeling proud',
  grumpy: 'Feeling quiet',
};

/** Short chip text for the Sprout stage, e.g. "Growing". */
export function moodLabel(mood: SproutMood): string {
  return LABELS[mood];
}

/** True for the quiet moods (droopy, sad, grumpy): the ones the cheer-up card answers. */
export function isQuietMood(mood: SproutMood): boolean {
  return QUIET_MOODS.includes(mood);
}

export const CHEER_UP_TITLE = 'Sprout perks up with a little activity';
export const CHEER_UP_BODY =
  'Add a split or a personal expense and Sprout cheers right up. Nothing is lost while it rests.';
export const CHEER_UP_BUTTON = 'Add expense';

/** Whole, non-negative count. Anything odd becomes 0. */
function count(n: number): number {
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Total of today's actions (counts only). */
export function todayTotal(c: TodayCounts): number {
  return count(c.expenses) + count(c.settlements) + count(c.scans) + count(c.friends);
}

/**
 * Today's non-zero parts joined with ", " (e.g. "2 expenses, 1 settle-up"),
 * or "A fresh day" when nothing is done yet.
 */
export function todayBreakdown(c: TodayCounts): string {
  const parts: string[] = [];
  const expenses = count(c.expenses);
  const settlements = count(c.settlements);
  const scans = count(c.scans);
  const friends = count(c.friends);
  if (expenses > 0) parts.push(expenses === 1 ? '1 expense' : `${expenses} expenses`);
  if (settlements > 0) parts.push(settlements === 1 ? '1 settle-up' : `${settlements} settle-ups`);
  if (scans > 0) parts.push(scans === 1 ? '1 receipt scanned' : `${scans} receipts scanned`);
  if (friends > 0) parts.push(friends === 1 ? '1 friend added' : `${friends} friends added`);
  return parts.length > 0 ? parts.join(', ') : 'A fresh day';
}
