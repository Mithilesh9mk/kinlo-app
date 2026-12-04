/**
 * Monthly budget maths (lib/budget.ts). Run with:
 *   npx tsx --test tests/budget.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBudget,
  periodFor,
  previousPeriodFor,
  istDayNumber,
  floor10,
  roundToNearest500,
  perDayPreview,
  lastPeriodSpend,
  budgetCopy,
  ordinal,
  isValidBudgetAmount,
  clampStartDay,
} from '../lib/budget';

// IST noon on a given date, as an instant.
const ist = (y: number, m: number, d: number, h = 12, min = 0) =>
  new Date(Date.UTC(y, m - 1, d, h, min) - 19_800_000);

test('worked example from the plan: 19 Dec, 6300 before today, 100 today', () => {
  const n = computeBudget({
    monthly: 10000,
    startDay: 1,
    now: ist(2026, 12, 19),
    spends: [
      { at: ist(2026, 12, 5), amount: 6300 },
      { at: ist(2026, 12, 19, 9), amount: 100 },
    ],
  })!;
  assert.equal(n.period.daysLeft, 13);
  assert.equal(n.dailyAllowance, 280); // 3700 / 13 = 284.6
  assert.equal(n.leftToday, 180); // 284.6 - 100 = 184.6
  assert.equal(n.tomorrow, 300); // 3600 / 12
  assert.equal(n.spentTotal, 6400);
  assert.equal(n.todayDone, false);
});

test('start day: period begins on the latest start day on or before today', () => {
  // start day 25, today 10 Jan -> period 25 Dec to 24 Jan
  const today = istDayNumber(ist(2027, 1, 10));
  const p = periodFor(today, 25);
  assert.equal(p.daysTotal, 31);
  assert.equal(p.daysLeft, 15); // 10..24 Jan
  assert.equal(p.nextStartDayOfMonth, 25);
  // on the start day itself the new period has just begun
  const p2 = periodFor(istDayNumber(ist(2027, 1, 25)), 25);
  assert.equal(p2.daysLeft, p2.daysTotal);
});

test('start day 28 never overflows February', () => {
  const p = periodFor(istDayNumber(ist(2027, 2, 27)), 28);
  assert.equal(p.daysTotal, 31); // 28 Jan to 27 Feb
  assert.equal(p.daysLeft, 1);
  const q = periodFor(istDayNumber(ist(2027, 2, 28)), 28);
  assert.equal(q.daysTotal, 28); // 28 Feb to 27 Mar
});

test('leap-year February has 29 days with start day 1', () => {
  const p = periodFor(istDayNumber(ist(2028, 2, 10)), 1);
  assert.equal(p.daysTotal, 29);
  assert.equal(p.daysLeft, 20);
});

test('previous period is the one right before', () => {
  const today = istDayNumber(ist(2026, 12, 19));
  const prev = previousPeriodFor(today, 1);
  assert.equal(prev.daysTotal, 30); // November
  assert.equal(prev.endDay, periodFor(today, 1).startDay - 1);
});

test('budget set mid-month uses spend so far and days left', () => {
  const n = computeBudget({
    monthly: 9000,
    startDay: 1,
    now: ist(2026, 12, 16), // 16 days left
    spends: [{ at: ist(2026, 12, 3), amount: 2600 }],
  })!;
  assert.equal(n.period.daysLeft, 16);
  assert.equal(n.dailyAllowance, 400); // 6400/16
  assert.equal(n.leftToday, 400);
  assert.equal(n.tomorrow, 420); // 6400 / 15 = 426.7
});

test('over today: today is done and tomorrow shrinks', () => {
  const n = computeBudget({
    monthly: 10000,
    startDay: 1,
    now: ist(2026, 12, 20), // 12 days left
    spends: [
      { at: ist(2026, 12, 4), amount: 6000 },
      { at: ist(2026, 12, 20, 8), amount: 700 },
    ],
  })!;
  // allowance 4000/12 = 333; spent 700 today -> over today
  assert.equal(n.leftToday, 0);
  assert.equal(n.todayDone, true);
  assert.equal(n.isOverMonth, false);
  assert.equal(n.tomorrow, 300); // 3300 / 11
  const c = budgetCopy(n);
  assert.equal(c.primary, "Today's done");
  assert.equal(c.secondary, 'Tomorrow about ₹300');
});

test('over the month: no negative numbers, neutral words', () => {
  const n = computeBudget({
    monthly: 10000,
    startDay: 1,
    now: ist(2026, 12, 25),
    spends: [{ at: ist(2026, 12, 10), amount: 11200 }],
  })!;
  assert.equal(n.isOverMonth, true);
  assert.equal(n.overBy, 1200);
  assert.equal(n.leftToday, 0);
  assert.equal(n.tomorrow, 0);
  assert.equal(n.usedFraction, 1);
  const c = budgetCopy(n);
  assert.equal(c.primary, '₹1,200 over this month');
  assert.equal(c.secondary, 'Resets on the 1st.');
  assert.ok(!/NaN|-/.test(c.primary + c.secondary));
});

test('last day of the period: tomorrow is a fresh month', () => {
  const n = computeBudget({
    monthly: 10000,
    startDay: 1,
    now: ist(2026, 12, 31),
    spends: [{ at: ist(2026, 12, 2), amount: 9000 }],
  })!;
  assert.equal(n.isLastDay, true);
  assert.equal(n.tomorrow, null);
  assert.equal(n.leftToday, 1000);
  assert.equal(budgetCopy(n).secondary, 'Tomorrow: fresh ₹10,000 month');
});

test('zero, negative, NaN and huge budgets return null', () => {
  for (const monthly of [0, -5, NaN, Infinity, 10_000_001]) {
    assert.equal(computeBudget({ monthly, startDay: 1, now: ist(2026, 12, 1), spends: [] }), null);
  }
  assert.equal(isValidBudgetAmount(10_000_000), true);
  assert.equal(isValidBudgetAmount(0), false);
});

test('IST midnight: 11:50 PM IST is today, 12:10 AM IST is tomorrow', () => {
  const late = ist(2026, 12, 19, 23, 50);
  const early = ist(2026, 12, 20, 0, 10);
  assert.equal(istDayNumber(late) + 1, istDayNumber(early));
  // 18:40 UTC on the 19th is 00:10 IST on the 20th
  assert.equal(istDayNumber(new Date('2026-12-19T18:40:00Z')), istDayNumber(early));
  // a spend at 23:50 IST counts as today even when "now" is 23:59 IST
  const n = computeBudget({
    monthly: 3100,
    startDay: 1,
    now: ist(2026, 12, 19, 23, 59),
    spends: [{ at: late, amount: 50 }],
  })!;
  assert.equal(n.spentToday, 50);
  assert.equal(n.spentBefore, 0);
});

test('spends outside the period, free or invalid amounts are ignored', () => {
  const n = computeBudget({
    monthly: 3100,
    startDay: 1,
    now: ist(2026, 12, 10),
    spends: [
      { at: ist(2026, 11, 30), amount: 999 }, // last period
      { at: ist(2027, 1, 1), amount: 999 }, // next period
      { at: ist(2026, 12, 5), amount: 0 },
      { at: ist(2026, 12, 5), amount: -40 },
      { at: ist(2026, 12, 5), amount: NaN },
      { at: 'not a date', amount: 50 },
    ],
  })!;
  assert.equal(n.spentTotal, 0);
});

test('a spend dated later in the period lowers tomorrow, not today', () => {
  const n = computeBudget({
    monthly: 3100,
    startDay: 1,
    now: ist(2026, 12, 20), // 12 days left
    spends: [{ at: ist(2026, 12, 22), amount: 1100 }],
  })!;
  assert.equal(n.spentLater, 1100);
  assert.equal(n.leftToday, 250); // 3100/12 = 258
  assert.equal(n.tomorrow, 180); // 2000 / 11
});

test('nearLimit flips at 90%', () => {
  const mk = (amount: number) =>
    computeBudget({ monthly: 1000, startDay: 1, now: ist(2026, 12, 10), spends: [{ at: ist(2026, 12, 2), amount }] })!;
  assert.equal(mk(899).nearLimit, false);
  assert.equal(mk(900).nearLimit, true);
});

test('first day of the period is flagged', () => {
  const n = computeBudget({ monthly: 3100, startDay: 1, now: ist(2027, 1, 1), spends: [] })!;
  assert.equal(n.isFirstDayOfPeriod, true);
  assert.equal(n.leftToday, 100);
});

test('rounding helpers', () => {
  assert.equal(floor10(299.99999999), 300);
  assert.equal(floor10(284.6), 280);
  assert.equal(floor10(9.9), 0);
  assert.equal(floor10(-4), 0);
  assert.equal(floor10(NaN), 0);
  assert.equal(roundToNearest500(9840), 10000);
  assert.equal(roundToNearest500(9700), 9500);
  assert.equal(roundToNearest500(0), 0);
  assert.equal(clampStartDay(0), 1);
  assert.equal(clampStartDay(40), 28);
  assert.equal(clampStartDay(NaN), 1);
});

test('ordinals', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 28].map(ordinal), [
    '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '28th',
  ]);
});

test('setup preview and last period spend', () => {
  const p = perDayPreview({ monthly: 10000, startDay: 1, now: ist(2026, 12, 14), spentSoFar: 0 })!;
  assert.equal(p.daysLeft, 18);
  assert.equal(p.perDay, 550); // 10000/18 = 555
  const q = perDayPreview({ monthly: 10000, startDay: 1, now: ist(2026, 12, 1), spentSoFar: 0 })!;
  assert.equal(q.perDay, 320); // 10000/31
  assert.equal(perDayPreview({ monthly: 0, startDay: 1, now: ist(2026, 12, 1), spentSoFar: 0 }), null);

  const last = lastPeriodSpend({
    startDay: 1,
    now: ist(2026, 12, 14),
    spends: [
      { at: ist(2026, 11, 3), amount: 4000 },
      { at: ist(2026, 11, 29), amount: 5840 },
      { at: ist(2026, 12, 2), amount: 111 },
    ],
  });
  assert.equal(last, 9840);
});

test('copy: normal day and singular day', () => {
  const n = computeBudget({
    monthly: 10000,
    startDay: 1,
    now: ist(2026, 12, 19),
    spends: [{ at: ist(2026, 12, 5), amount: 6300 }],
  })!;
  const c = budgetCopy(n);
  assert.equal(c.primary, '₹280 left today');
  assert.equal(c.secondary, 'Tomorrow about ₹300');
  assert.equal(c.bar, '₹6,300 of ₹10,000, 13 days left');
  assert.match(c.a11y, /^₹280 left to spend today\. Tomorrow about ₹300\. ₹6,300 of ₹10,000, 13 days left\.$/);
  const last = computeBudget({ monthly: 10000, startDay: 1, now: ist(2026, 12, 31), spends: [] })!;
  assert.match(budgetCopy(last).bar, /1 day left$/);
});
