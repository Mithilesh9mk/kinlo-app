/**
 * Sprout habit loop: starter steps, today's nudge and streak milestones.
 * PURE (no React / Supabase imports), unit-tested with
 * `npx tsx --test tests/sprout-habits.test.ts`.
 *
 * Built only from the per-day counts Sprout already has (model.ts). Nothing
 * here reads balances or amounts, so money can never change what it says
 * (same rule as lines.ts). Streak data stays local (CHARACTER_PLAN.md §3).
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
  /** Logged at least once today: the day is done. */
  | 'done'
  /** A run is going and today is still open: keep it. */
  | 'keep'
  /** 2+ quiet days: one log perks Sprout up. */
  | 'revive'
  /** Active before, not today, no run to protect (e.g. 1 quiet day after a 1-day run). */
  | 'nudge';

export interface TodayNudge {
  kind: NudgeKind;
  /** One short line for the Home card. No money words, no guilt. */
  text: string;
  /** Show the "Log an expense" button. */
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

function activeToday(counts: SproutCounts, now: Date): boolean {
  const d = istDay(now);
  const maps = [counts.expensesByDay, counts.settlementsByDay, counts.scansByDay, counts.friendsByDay];
  return maps.some((m) => typeof m?.[d] === 'number' && m[d] > 0);
}

/**
 * What the Home card should nudge toward today. Same IST day and streak rules
 * as streakInfo, so the nudge and Sprout's mood always agree.
 */
export function todayNudge(counts: SproutCounts | null | undefined, now: Date): TodayNudge {
  const { streakDays, daysQuiet } = streakInfo(counts ?? null, now);
  const base = { streakDays, daysQuiet };
  if (!counts || !hasAny(counts)) {
    return { ...base, kind: 'start', text: 'Log your first expense to help Sprout grow.', showAction: true };
  }
  if (activeToday(counts, now)) {
    // The Home card already shows "N days in a row" under the bar, so no count here.
    const text = streakDays >= 2 ? 'Today is done. See you tomorrow!' : 'Today is done. Sprout is happy.';
    return { ...base, kind: 'done', text, showAction: false };
  }
  if (daysQuiet >= 2) {
    return { ...base, kind: 'revive', text: 'One quick log perks Sprout right up.', showAction: true };
  }
  if (streakDays >= 2) {
    return { ...base, kind: 'keep', text: `Log one thing today to keep your ${streakDays} days in a row.`, showAction: true };
  }
  return { ...base, kind: 'nudge', text: 'Log one thing today to start a run.', showAction: true };
}

/** Every line todayNudge can produce for a range of streaks (tests only). */
export function allNudgeTexts(): string[] {
  const out = new Set<string>([
    'Log your first expense to help Sprout grow.',
    'Today is done. Sprout is happy.',
    'One quick log perks Sprout right up.',
    'Log one thing today to start a run.',
    'Today is done. See you tomorrow!',
  ]);
  for (let s = 2; s <= 120; s++) {
    out.add(`Log one thing today to keep your ${s} days in a row.`);
  }
  return [...out];
}

/** Milestone celebration line (shown once per milestone). */
export function milestoneLine(m: number): string {
  if (m >= 100) return `${m} days in a row! You and I are unstoppable.`;
  if (m >= 30) return `${m} days in a row! I am so proud of us.`;
  if (m >= 7) return `${m} days in a row! A whole habit now.`;
  return `${m} days in a row! We are on a roll.`;
}

// ------------------------------------------------------------ streak reminder

/** Local hour (Asia/Kolkata) the opt-in streak reminder fires. */
export const REMINDER_HOUR_IST = 22;
/** Only runs at least this long are worth a reminder (keeps it rare and calm). */
export const REMINDER_MIN_STREAK = 2;

const IST_MS = (5 * 60 + 30) * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

/**
 * When the opt-in streak reminder should fire, or null for "do not schedule".
 * The run breaks after two quiet days in a row (one grace day, streakInfo),
 * so the last safe day to log is the day after the last active day. The
 * reminder fires at 22:00 IST on that day, only if it is still in the future
 * and the run is at least REMINDER_MIN_STREAK days. Logging moves the last
 * active day forward, so rescheduling on every refresh replaces it.
 */
export function nextReminderAt(counts: SproutCounts | null | undefined, now: Date): Date | null {
  const { streakDays, daysQuiet } = streakInfo(counts ?? null, now);
  if (streakDays < REMINDER_MIN_STREAK) return null;
  // IST midnight (as a UTC instant) of today, then of the last safe day.
  const todayStart = Math.floor((now.getTime() + IST_MS) / DAY) * DAY - IST_MS;
  const lastActiveStart = todayStart - daysQuiet * DAY;
  const at = new Date(lastActiveStart + DAY + REMINDER_HOUR_IST * 60 * 60 * 1000);
  return at.getTime() > now.getTime() ? at : null;
}

/** Reminder text. Same guardrails as lines.ts: no money words, no guilt. */
export function reminderBody(streakDays: number): string {
  const s = Math.max(REMINDER_MIN_STREAK, Math.floor(Number(streakDays)) || 0);
  return `Log one thing today to keep your ${s} days in a row.`;
}
