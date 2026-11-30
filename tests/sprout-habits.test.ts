/**
 * Sprout habit loop — lib/sprout/habits.ts
 *
 * Run with: npx tsx --test tests/sprout-habits.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  allNudgeTexts,
  isMilestone,
  milestoneLine,
  milestoneReached,
  milestoneToCelebrate,
  nextMilestone,
  nextReminderAt,
  nextStarterStep,
  reminderBody,
  starterSteps,
  todayNudge,
} from '../lib/sprout/habits';
import { EMPTY_COUNTS, istDay, type SproutCounts } from '../lib/sprout/model';

const DAY = 24 * 60 * 60 * 1000;
// 2026-11-30 12:00 IST
const NOW = new Date('2026-11-30T06:30:00Z');
const dayKey = (offset: number) => istDay(new Date(NOW.getTime() - offset * DAY));

function withExpenses(offsets: number[], extra: Partial<SproutCounts> = {}): SproutCounts {
  const expensesByDay: Record<string, number> = {};
  for (const o of offsets) expensesByDay[dayKey(o)] = 1;
  return { ...EMPTY_COUNTS, ...extra, expensesByDay };
}

// ---- starter steps

test('starter steps: brand-new user has all four open, expense first', () => {
  const steps = starterSteps(EMPTY_COUNTS);
  assert.deepEqual(steps.map((s) => s.id), ['expense', 'friend', 'scan', 'circle']);
  assert.ok(steps.every((s) => !s.done));
  assert.equal(nextStarterStep(null)?.id, 'expense');
});

test('starter steps: done is lifetime, from any day', () => {
  const c = withExpenses([40], { friendsByDay: { [dayKey(3)]: 1 }, circles: 1 });
  const done = Object.fromEntries(starterSteps(c).map((s) => [s.id, s.done]));
  assert.deepEqual(done, { expense: true, friend: true, scan: false, circle: true });
  assert.equal(nextStarterStep(c)?.id, 'scan');
});

test('starter steps: all done gives no next step', () => {
  const c = withExpenses([0], { friendsByDay: { a: 1 }, scansByDay: { b: 2 }, circles: 2 });
  assert.equal(nextStarterStep(c), null);
});

// ---- milestones

test('milestones: next milestone and remaining', () => {
  assert.deepEqual(nextMilestone(0), { target: 3, remaining: 3 });
  assert.deepEqual(nextMilestone(3), { target: 7, remaining: 4 });
  assert.deepEqual(nextMilestone(29), { target: 30, remaining: 1 });
  assert.deepEqual(nextMilestone(100), { target: 150, remaining: 50 });
  assert.deepEqual(nextMilestone(151), { target: 200, remaining: 49 });
});

test('milestones: reached and isMilestone agree', () => {
  for (let s = 0; s <= 260; s++) {
    const r = milestoneReached(s);
    assert.ok(r <= s);
    if (r > 0) assert.ok(isMilestone(r), `reached ${r} must be a milestone`);
    assert.ok(nextMilestone(s).target > s);
    assert.ok(isMilestone(nextMilestone(s).target));
  }
  assert.equal(milestoneReached(2), 0);
  assert.equal(milestoneReached(8), 7);
  assert.equal(milestoneReached(199), 150);
});

test('milestones: fire once, never on first run, never for a lower one', () => {
  assert.equal(milestoneToCelebrate(7, null), null, 'first run stores a baseline only');
  assert.equal(milestoneToCelebrate(7, 3), 7);
  assert.equal(milestoneToCelebrate(7, 7), null);
  assert.equal(milestoneToCelebrate(3, 7), null, 'a rebuilt run does not replay a lower milestone');
  assert.equal(milestoneToCelebrate(2, 0), null);
  assert.equal(milestoneToCelebrate(3, 0), 3);
});

// ---- today nudge

test('nudge: new user is pointed at the first expense', () => {
  const n = todayNudge(EMPTY_COUNTS, NOW);
  assert.equal(n.kind, 'start');
  assert.equal(n.showAction, true);
});

test('nudge: logged today = done, no button', () => {
  const n = todayNudge(withExpenses([0, 1, 2]), NOW);
  assert.equal(n.kind, 'done');
  assert.equal(n.showAction, false);
  assert.equal(n.streakDays, 3);
});

test('nudge: a run with today open = keep, and it names the run', () => {
  const n = todayNudge(withExpenses([1, 2, 3]), NOW);
  assert.equal(n.kind, 'keep');
  assert.match(n.text, /3 days in a row/);
});

test('nudge: 2+ quiet days = revive, agrees with the wilted mood', () => {
  const n = todayNudge(withExpenses([2, 3]), NOW);
  assert.equal(n.kind, 'revive');
  assert.ok(n.daysQuiet >= 2);
});

test('nudge: a single earlier day = plain nudge', () => {
  assert.equal(todayNudge(withExpenses([1]), NOW).kind, 'nudge');
});

// ---- reminder

test('reminder: none for runs shorter than two days', () => {
  assert.equal(nextReminderAt(EMPTY_COUNTS, NOW), null);
  assert.equal(nextReminderAt(withExpenses([0]), NOW), null);
});

test('reminder: active today -> tomorrow 20:00 IST (the grace day is the last safe day)', () => {
  const at = nextReminderAt(withExpenses([0, 1]), NOW);
  assert.equal(at?.toISOString(), '2026-12-01T14:30:00.000Z');
});

test('reminder: last active yesterday -> today 20:00 IST', () => {
  const at = nextReminderAt(withExpenses([1, 2]), NOW);
  assert.equal(at?.toISOString(), '2026-11-30T14:30:00.000Z');
});

test('reminder: past 20:00 on the last safe day -> nothing scheduled', () => {
  const late = new Date('2026-11-30T15:00:00Z'); // 20:30 IST
  assert.equal(nextReminderAt(withExpenses([1, 2]), late), null);
});

test('reminder: broken run (2+ quiet days) -> nothing', () => {
  assert.equal(nextReminderAt(withExpenses([2, 3, 4]), NOW), null);
});

// ---- copy guardrails (same rule as tests/sprout-lines.test.ts)

const BANNED = [
  'owe', 'owed', 'owes', 'owing', 'debt', 'debts', 'forgot', 'forget', 'alone', 'behind', 'lazy',
  'lost', 'lose', 'late', 'rupee', 'rupees', 'rs', 'inr', 'dollar', 'dollars', 'money', 'cash',
  'paid', 'pay', 'price', 'break', 'broken', 'fail',
];

test('habit copy is free of money and guilt words', () => {
  const texts = [
    ...allNudgeTexts(),
    ...[3, 7, 14, 30, 50, 100, 150].map(milestoneLine),
    ...[2, 5, 40].map(reminderBody),
  ];
  for (const t of texts) {
    const words = t.toLowerCase().match(/[a-z]+/g) ?? [];
    for (const w of words) assert.ok(!BANNED.includes(w), `"${t}" uses "${w}"`);
    assert.ok(!/[₹$]/.test(t), `"${t}" has a currency sign`);
  }
});
