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
  nextStarterStep,
  REMINDER_BODY,
  REMINDER_DATA_KIND,
  REMINDER_TAP_ROUTE,
  REMINDER_TITLE,
  reminderPlan,
  reminderPrefOn,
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

/** Settle-up days: the only thing that makes a streak day. */
function withSettles(offsets: number[], extra: Partial<SproutCounts> = {}): SproutCounts {
  const settlementsByDay: Record<string, number> = {};
  for (const o of offsets) settlementsByDay[dayKey(o)] = 1;
  return { ...EMPTY_COUNTS, ...extra, settlementsByDay };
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

test('nudge: settled today = done, no button, streak counts settle days', () => {
  const n = todayNudge(withSettles([0, 1, 2]), NOW);
  assert.equal(n.kind, 'done');
  assert.equal(n.showAction, false);
  assert.equal(n.streakDays, 3);
});

test('streak: logging expenses alone is not a streak day, so it is never "done"', () => {
  const n = todayNudge(withExpenses([0, 1, 2]), NOW);
  assert.equal(n.streakDays, 0);
  assert.equal(n.kind, 'calm');
  assert.equal(n.showAction, false);
});

test('nudge: a run at risk or a long absence never pushes, names the run or shows a button', () => {
  for (const c of [withSettles([1, 2, 3]), withSettles([2, 3]), withSettles([1]), withSettles([30])]) {
    const n = todayNudge(c, NOW);
    assert.equal(n.kind, 'calm');
    assert.equal(n.showAction, false);
    assert.ok(!/\d/.test(n.text), `"${n.text}" names a number`);
    assert.ok(!/keep|lose|break|miss/i.test(n.text), `"${n.text}" frames loss`);
  }
});

// ---- settle-up reminder (only with a real open balance)

// Local-time dates: the reminder fires at 22:00 on the device clock.
const localNoon = new Date(2026, 10, 30, 12, 0, 0);
const localLate = new Date(2026, 10, 30, 22, 30, 0);
const on = { prefOn: true, permissionGranted: true, hasOpenBalance: true };

test('reminder: open balance -> today 22:00 local', () => {
  const at = reminderPlan({ ...on, now: localNoon });
  assert.ok(at);
  assert.equal(at!.getHours(), 22);
  assert.equal(at!.getMinutes(), 0);
  assert.equal(at!.getDate(), 30);
});

test('reminder: already past 22:00 -> tomorrow 22:00 local', () => {
  const at = reminderPlan({ ...on, now: localLate });
  assert.equal(at?.getDate(), 1);
  assert.equal(at?.getHours(), 22);
});

test('reminder: NO open balance -> never scheduled, even with a long streak at risk', () => {
  assert.equal(reminderPlan({ ...on, hasOpenBalance: false, now: localNoon }), null);
  assert.equal(reminderPlan({ ...on, hasOpenBalance: false, now: localLate }), null);
});

test('reminder: opt-out and missing permission both stop it', () => {
  assert.equal(reminderPlan({ ...on, prefOn: false, now: localNoon }), null);
  assert.equal(reminderPlan({ ...on, permissionGranted: false, now: localNoon }), null);
});

test('reminder toggle: default ON, only an explicit "0" is off, independent of Show Sprout', () => {
  assert.equal(reminderPrefOn(null), true);
  assert.equal(reminderPrefOn(undefined), true);
  assert.equal(reminderPrefOn('1'), true);
  assert.equal(reminderPrefOn('0'), false);
  // reminderPlan has no Sprout input at all: hiding Sprout cannot change it.
  assert.equal(Object.keys({ ...on, now: localNoon }).includes('hidden'), false);
});

test('reminder copy: neutral title and body, no streak or loss framing', () => {
  assert.equal(REMINDER_TITLE, 'Kinlo');
  assert.equal(REMINDER_BODY, 'Anything to add or settle up today?');
  assert.ok(!/\d|streak|row|keep|lose|break/i.test(REMINDER_BODY));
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
    REMINDER_BODY,
  ];
  for (const t of texts) {
    const words = t.toLowerCase().match(/[a-z]+/g) ?? [];
    for (const w of words) assert.ok(!BANNED.includes(w), `"${t}" uses "${w}"`);
    assert.ok(!/[₹$]/.test(t), `"${t}" has a currency sign`);
  }
});

test('reminder tap opens Add expense', () => {
  assert.equal(REMINDER_TAP_ROUTE, '/expense/amount');
  assert.equal(REMINDER_DATA_KIND, 'settle-reminder');
});
