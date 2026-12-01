/**
 * Sprout habit loop: starter steps, today's nudge and streak milestones.
 * PURE (no React / Supabase imports), unit-tested with
 * `npx tsx --test tests/sprout-habits.test.ts`.
 *
 * Built only from the per-day counts Sprout already has (model.ts). Copy never
 * reads balances or amounts, so money can never change what it says (same rule
 * as lines.ts). The one money-aware decision, whether a reminder may fire at
 * all, is reminderPlan, which takes a plain boolean. Streak data stays local
 * (CHARACTER_PLAN.md §3).
 */
import { istDay, streakInfo, type DayCounts, type SproutCounts } from './model';

// ---------------------------------------------------------------- starter steps

export type StarterStepId = 'expense' | 'friend' | 'scan' | 'circle';

export interface StarterStep {
  id: StarterStepId;
  /** Short imperative label, e.g. "Log your first expense". */
  label: string;
  /** Points the first one earns (matches POINT_WEIGHTS). */
  points: number;
  done: boolean;
}

/** Starter steps show only below this level; past it the daily nudge takes over. */
export const STARTER_MAX_LEVEL = 5;

/** Order = the order a new user is guided through. */
const STARTER: readonly Omit<StarterStep, 'done'>[] = [
  { id: 'expense', label: 'Log your first expense', points: 1 },
  { id: 'friend', label: 'Add a friend', points: 2 },
  { id: 'scan', label: 'Scan a payment screenshot', points: 1 },
  { id: 'circle', label: 'Start or join a circle', points: 2 },
];

function sumDays(days: DayCounts | undefined): number {
  if (!days || typeof days !== 'object') return 0;
  let n = 0;
  for (const k of Object.keys(days)) {
    const v = days[k];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) n += Math.floor(v);
  }
  return n;
}

/**
 * The four first steps and whether each is done. A step counts as done once
 * the user has ever done it (lifetime, from the cached counts). Settlements
 * are not a starter step: they need someone to owe first.
 */
export function starterSteps(counts: SproutCounts | null | undefined): StarterStep[] {
  const c = counts;
  const done: Record<StarterStepId, boolean> = {
    expense: !!c && sumDays(c.expensesByDay) > 0,
    friend: !!c && sumDays(c.friendsByDay) > 0,
    scan: !!c && sumDays(c.scansByDay) > 0,
    circle: !!c && typeof c.circles === 'number' && c.circles > 0,
  };
  return STARTER.map((s) => ({ ...s, done: done[s.id] }));
}

/** First step not yet done, or null when all four are done. */
export function nextStarterStep(counts: SproutCounts | null | undefined): StarterStep | null {
  return starterSteps(counts).find((s) => !s.done) ?? null;
}

// ---------------------------------------------------------- streak milestones

/** Fixed milestones, then every MILESTONE_STEP days after the last one. */
export const STREAK_MILESTONES = [3, 7, 14, 30, 50, 100] as const;
export const MILESTONE_STEP = 50;

/** The smallest milestone strictly greater than `streakDays`. Endless. */
export function nextMilestone(streakDays: number): { target: number; remaining: number } {
  const s = Math.max(0, Math.floor(Number(streakDays)) || 0);
  const fixed = STREAK_MILESTONES.find((m) => m > s);
  const last = STREAK_MILESTONES[STREAK_MILESTONES.length - 1];
  const target = fixed ?? last + MILESTONE_STEP * (Math.floor((s - last) / MILESTONE_STEP) + 1);
  return { target, remaining: target - s };
}

/** True if `n` is a milestone (fixed list, then every 50 after 100). */
export function isMilestone(n: number): boolean {
  const s = Math.floor(Number(n));
  if (!Number.isFinite(s) || s < 1) return false;
  if ((STREAK_MILESTONES as readonly number[]).includes(s)) return true;
  const last = STREAK_MILESTONES[STREAK_MILESTONES.length - 1];
  return s > last && (s - last) % MILESTONE_STEP === 0;
}

/** Largest milestone <= streakDays, or 0 if none reached yet. */
export function milestoneReached(streakDays: number): number {
  const s = Math.max(0, Math.floor(Number(streakDays)) || 0);
  const last = STREAK_MILESTONES[STREAK_MILESTONES.length - 1];
  if (s >= last) return last + MILESTONE_STEP * Math.floor((s - last) / MILESTONE_STEP);
  let best = 0;
  for (const m of STREAK_MILESTONES) if (m <= s) best = m;
  return best;
}

/**
 * A milestone to celebrate now, or null. Fires once per milestone: the caller
 * stores the returned value as `lastCelebrated`. A broken streak that climbs
 * back to the same milestone does not fire again until a higher one, which
 * keeps it special. `lastCelebrated` null = never stored (first run): the
 * caller stores the baseline, nothing fires, so existing long streaks do not
 * replay old milestones on update.
 */
export function milestoneToCelebrate(streakDays: number, lastCelebrated: number | null): number | null {
  const reached = milestoneReached(streakDays);
  if (reached === 0 || lastCelebrated == null) return null;
  return reached > lastCelebrated ? reached : null;
}

// ------------------------------------------------------------------ today nudge

export type NudgeKind =
  /** Nothing ever logged: point at the first starter step. */
  | 'start'
  /** Settled up today: the streak day is done. */
  | 'done'
  /** Anything else: a calm, optional line. No button, no loss framing. */
  | 'calm';

export interface TodayNudge {
  kind: NudgeKind;
  /** One short line for the Home card. No money words, no guilt. */
  text: string;
  /** Show the "Log an expense" button (only for brand-new users). */
  showAction: boolean;
  streakDays: number;
  daysQuiet: number;
}

function hasAny(counts: SproutCounts): boolean {
  return (
    sumDays(counts.expensesByDay) +
      sumDays(counts.settlementsByDay) +
      sumDays(counts.scansByDay) +
      sumDays(counts.friendsByDay) >
    0
  );
}

function settledToday(counts: SproutCounts, now: Date): boolean {
  const v = counts.settlementsByDay?.[istDay(now)];
  return typeof v === 'number' && v > 0;
}

/**
 * What the Home card should say today. The streak counts settle-up days only
 * (streakInfo), so "done" means settled today. The card never pushes the user
 * to log or settle: a streak at risk is not a reason to nudge (only a real open
 * balance is, and that is the 10 PM reminder, not this card).
 */
export function todayNudge(counts: SproutCounts | null | undefined, now: Date): TodayNudge {
  const { streakDays, daysQuiet } = streakInfo(counts ?? null, now);
  const base = { streakDays, daysQuiet };
  if (!counts || !hasAny(counts)) {
    return { ...base, kind: 'start', text: 'Log your first expense to help Sprout grow.', showAction: true };
  }
  if (settledToday(counts, now)) {
    // The Home card already shows "N days in a row" under the bar, so no count here.
    const text = streakDays >= 2 ? 'You settled up today. See you tomorrow!' : 'You settled up today. Sprout is happy.';
    return { ...base, kind: 'done', text, showAction: false };
  }
  return { ...base, kind: 'calm', text: 'Settling up with a friend helps Sprout grow.', showAction: false };
}

/** Every line todayNudge can produce (tests only). */
export function allNudgeTexts(): string[] {
  return [
    'Log your first expense to help Sprout grow.',
    'You settled up today. Sprout is happy.',
    'You settled up today. See you tomorrow!',
    'Settling up with a friend helps Sprout grow.',
  ];
}

/** Milestone celebration line (shown once per milestone). */
export function milestoneLine(m: number): string {
  if (m >= 100) return `${m} days of settling up. Steady work.`;
  if (m >= 30) return `${m} days of settling up. Calm and steady.`;
  if (m >= 7) return `${m} days of settling up. A steady habit now.`;
  return `${m} days of settling up. Nice and tidy.`;
}

// ------------------------------------------------------------ settle-up reminder

/** Local hour (device time zone) the settle-up reminder fires. */
export const REMINDER_HOUR_LOCAL = 22;

export const REMINDER_TITLE = 'Kinlo';
/** Neutral, no streak or loss framing. Sent only when money is actually open. */
export const REMINDER_BODY = 'Anything to add or settle up today?';
/** Notification payload marker: a tap on the 10 PM reminder opens Add expense. */
export const REMINDER_TAP_ROUTE = '/expense/amount';
export const REMINDER_DATA_KIND = 'settle-reminder';

/** Stored pref string to on/off. Default ON: only an explicit '0' is off (opt-out). */
export function reminderPrefOn(raw: string | null | undefined): boolean {
  return raw !== '0';
}

/**
 * When the settle-up reminder should fire, or null for "do not schedule".
 * The ONLY reasons to schedule are: the user has not opted out, the phone
 * allows notifications, and there is a real open balance (they owe or are
 * owed). A streak at risk is never a reason. Fires at the next 22:00 local
 * time; every Sprout refresh re-plans it, so settling up clears it.
 * Independent of the "Show Sprout" setting.
 */
export function reminderPlan(input: {
  prefOn: boolean;
  permissionGranted: boolean;
  hasOpenBalance: boolean;
  now: Date;
}): Date | null {
  const { prefOn, permissionGranted, hasOpenBalance, now } = input;
  if (!prefOn || !permissionGranted || !hasOpenBalance) return null;
  const at = new Date(now);
  at.setHours(REMINDER_HOUR_LOCAL, 0, 0, 0);
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
  return at;
}
