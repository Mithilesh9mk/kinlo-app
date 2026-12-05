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
  istDayStartMs,
  floor10,
  roundToNearest500,
  perDayPreview,
  lastPeriodSpend,
  budgetCopy,
  ordinal,
  isValidBudgetAmount,
  clampStartDay,
  tomorrowFloor,
  whatIf,
  pace,
  projection,
  dailyTotals,
  categoryTotals,
  heroCopy,
  periodLabel,
  spendQuestionCopy,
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

// ---------------------------------------------------------------------------
// Insights numbers
// ---------------------------------------------------------------------------

// Worked example: 15000 monthly, 14 days left (18 Dec), 8200 before today, 120 today.
const worked = (spends = [
  { at: ist(2026, 12, 5), amount: 8200 },
  { at: ist(2026, 12, 18, 9), amount: 120 },
]) => computeBudget({ monthly: 15000, startDay: 1, now: ist(2026, 12, 18), spends })!;

test('tomorrowFloor: worked check gives 480', () => {
  const n = worked();
  assert.equal(n.period.daysLeft, 14);
  assert.equal(tomorrowFloor(n), 480);
});

test('tomorrowFloor: null on the last day', () => {
  const n = computeBudget({ monthly: 10000, startDay: 1, now: ist(2026, 12, 31), spends: [] })!;
  assert.equal(tomorrowFloor(n), null);
});

test('tomorrowFloor: overspent today counts as nothing left today, never negative', () => {
  // 12 days left; 6000 before today, 700 today: allowance 333, so rawLeft is 0.
  const n = computeBudget({
    monthly: 10000,
    startDay: 1,
    now: ist(2026, 12, 20),
    spends: [
      { at: ist(2026, 12, 4), amount: 6000 },
      { at: ist(2026, 12, 20, 8), amount: 700 },
    ],
  })!;
  assert.equal(tomorrowFloor(n), 300); // 3300 / 11
  // Month already gone: still never negative.
  const over = computeBudget({
    monthly: 10000,
    startDay: 1,
    now: ist(2026, 12, 25),
    spends: [{ at: ist(2026, 12, 10), amount: 11200 }],
  })!;
  assert.equal(tomorrowFloor(over), 0);
});

test('whatIf: normal case, 500 more today and 800 tomorrow', () => {
  assert.deepEqual(whatIf(worked(), 500, 800), { tomorrow: 470, restPerDay: 440, restDays: 12, endsOverBy: 0 });
});

test('whatIf: over the month reports how far over', () => {
  const n = worked([{ at: ist(2026, 12, 5), amount: 15800 }]);
  assert.equal(n.spentTotal, 15800);
  const r = whatIf(n, 300, 300);
  assert.equal(r.endsOverBy, 1400);
  assert.equal(r.tomorrow, 0);
  assert.equal(r.restPerDay, 0);
});

test('whatIf: last day has no tomorrow and no rest days', () => {
  const n = computeBudget({ monthly: 10000, startDay: 1, now: ist(2026, 12, 31), spends: [] })!;
  const r = whatIf(n, 0, 0);
  assert.equal(r.tomorrow, null);
  assert.equal(r.restDays, 0);
  assert.equal(r.restPerDay, null);
});

test('whatIf: two days left has no rest-per-day figure', () => {
  const n = computeBudget({ monthly: 10000, startDay: 1, now: ist(2026, 12, 30), spends: [] })!;
  const r = whatIf(n, 0, 0);
  assert.equal(r.restDays, 0);
  assert.equal(r.restPerDay, null);
  assert.equal(r.tomorrow, 10000);
});

test('whatIf: negative, NaN and infinite inputs clamp to 0', () => {
  const n = worked();
  const zero = whatIf(n, 0, 0);
  assert.deepEqual(whatIf(n, -500, NaN), zero);
  assert.deepEqual(whatIf(n, Infinity, -Infinity), zero);
  assert.deepEqual(whatIf(n, -1, 0), zero);
});

test('pace: day 1 is an even share of the month', () => {
  const n = computeBudget({ monthly: 15000, startDay: 1, now: ist(2026, 12, 1), spends: [] })!;
  const p = pace(n);
  assert.ok(Math.abs(p.evenByToday - 15000 / 31) < 1e-9);
  assert.equal(p.aheadBy, 480); // 483.9 is 484, to the nearest 10
});

test('pace: mid-month under pace, nearest Rs 10 (18 Dec, 390)', () => {
  // 15000 x 18/31 = 8709.7; spent 8320 -> 389.7 -> 390
  assert.equal(pace(worked()).aheadBy, 390);
});

test('pace: over pace is negative', () => {
  const n = worked([{ at: ist(2026, 12, 5), amount: 9000 }]);
  assert.equal(pace(n).aheadBy, -290); // 8709.7 - 9000 = -290.3
});

test('projection: null on days 1 to 3', () => {
  for (const day of [1, 2, 3]) {
    const n = computeBudget({ monthly: 15000, startDay: 1, now: ist(2026, 12, day), spends: [] })!;
    assert.equal(projection(n), null, `day ${day}`);
  }
});

test('projection: worked check gives 14330', () => {
  assert.equal(projection(worked()), 14330); // 8320 / 18 x 31 = 14328.9
});

test('dailyTotals: length of a 31-day and a 28-day period', () => {
  const dec = periodFor(istDayNumber(ist(2026, 12, 15)), 1);
  assert.equal(dailyTotals([], dec).length, 31);
  const feb = periodFor(istDayNumber(ist(2027, 2, 10)), 1);
  assert.equal(feb.daysTotal, 28);
  assert.equal(dailyTotals([], feb).length, 28);
});

test('dailyTotals: 23:50 IST and 00:10 IST land on different days', () => {
  const dec = periodFor(istDayNumber(ist(2026, 12, 15)), 1);
  const t = dailyTotals(
    [
      { at: ist(2026, 12, 19, 23, 50), amount: 100 },
      { at: ist(2026, 12, 20, 0, 10), amount: 200 },
    ],
    dec,
  );
  assert.equal(t[18], 100); // 19 Dec
  assert.equal(t[19], 200); // 20 Dec
  assert.equal(t.reduce((a, b) => a + b, 0), 300);
});

test('dailyTotals: spends outside the period are ignored, bad amounts skipped', () => {
  const dec = periodFor(istDayNumber(ist(2026, 12, 15)), 1);
  const t = dailyTotals(
    [
      { at: ist(2026, 11, 30), amount: 999 },
      { at: ist(2027, 1, 1), amount: 999 },
      { at: ist(2026, 12, 5), amount: 50 },
      { at: ist(2026, 12, 5), amount: NaN },
      { at: ist(2026, 12, 5), amount: -10 },
      { at: ist(2026, 12, 5), amount: 0 },
    ],
    dec,
  );
  assert.equal(t[4], 50);
  assert.equal(t.reduce((a, b) => a + b, 0), 50);
});

test('dailyTotals: start day 28 indexes from the 28th of the previous month', () => {
  // 10 Dec with start day 28: period 28 Nov to 27 Dec, 30 days.
  const p = periodFor(istDayNumber(ist(2026, 12, 10)), 28);
  assert.equal(p.daysTotal, 30);
  const t = dailyTotals(
    [
      { at: ist(2026, 11, 28), amount: 50 },
      { at: ist(2026, 12, 27), amount: 70 },
      { at: ist(2026, 12, 28), amount: 999 }, // next period
    ],
    p,
  );
  assert.equal(t.length, 30);
  assert.equal(t[0], 50);
  assert.equal(t[29], 70);
  assert.equal(t.reduce((a, b) => a + b, 0), 120);
});

test('categoryTotals: top 5 and Other for the rest', () => {
  const spends = [
    { category: 'a', amount: 700 },
    { category: 'b', amount: 600 },
    { category: 'c', amount: 500 },
    { category: 'd', amount: 400 },
    { category: 'e', amount: 300 },
    { category: 'f', amount: 200 },
    { category: 'g', amount: 100 },
  ];
  const r = categoryTotals(spends);
  assert.equal(r.length, 6);
  assert.deepEqual(r.map((x) => x.category), ['a', 'b', 'c', 'd', 'e', 'other']);
  assert.deepEqual(r[5], { category: 'other', total: 300, count: 2 });
});

test('categoryTotals: five or fewer categories, no Other row', () => {
  const r = categoryTotals([
    { category: 'rent', amount: 100 },
    { category: 'food', amount: 300 },
    { category: 'travel', amount: 200 },
  ]);
  assert.deepEqual(r.map((x) => x.category), ['food', 'travel', 'rent']);
  assert.ok(!r.some((x) => x.category === 'other'));
});

test('categoryTotals: ties sort by name A to Z', () => {
  const r = categoryTotals([
    { category: 'zeta', amount: 100 },
    { category: 'mid', amount: 50 },
    { category: 'alpha', amount: 100 },
  ]);
  assert.deepEqual(r.map((x) => x.category), ['alpha', 'zeta', 'mid']);
});

test('categoryTotals: an existing other in the top is folded into the last Other row', () => {
  const spends = [
    { category: 'a', amount: 700 },
    { category: 'other', amount: 600 },
    { category: 'b', amount: 500 },
    { category: 'c', amount: 400 },
    { category: 'd', amount: 300 },
    { category: 'e', amount: 200 },
    { category: 'f', amount: 100 },
  ];
  const r = categoryTotals(spends);
  assert.deepEqual(r.map((x) => x.category), ['a', 'b', 'c', 'd', 'other']);
  assert.deepEqual(r[4], { category: 'other', total: 900, count: 3 }); // 600 + 200 + 100
});

test('categoryTotals: empty input, bad amounts ignored, input not mutated', () => {
  assert.deepEqual(categoryTotals([]), []);
  const input = [
    { category: 'food', amount: NaN },
    { category: 'food', amount: -5 },
    { category: 'rent', amount: 0 },
    { category: 'food', amount: 120 },
    { category: 'rent', amount: Infinity },
  ];
  const before = structuredClone(input);
  assert.deepEqual(categoryTotals(input), [{ category: 'food', total: 120, count: 1 }]);
  assert.deepEqual(input, before);
});

// ---------------------------------------------------------------------------
// heroCopy: the Home hero card's words
// ---------------------------------------------------------------------------

test('heroCopy: worked check, 18 Dec with 8200 before today and 120 today', () => {
  const c = heroCopy(
    computeBudget({
      monthly: 15000,
      startDay: 1,
      now: ist(2026, 12, 18),
      spends: [
        { at: ist(2026, 12, 5), amount: 8200 },
        { at: ist(2026, 12, 18, 9), amount: 120 },
      ],
    })!,
  );
  assert.equal(c.kicker, 'December budget');
  assert.equal(c.primary, '₹360 left today');
  assert.equal(c.sub, 'Use all ₹360 today and the days after drop to ₹480 a day.');
  assert.deepEqual(c.cells, [
    { label: 'Daily budget', value: '₹480', highlight: true },
    { label: 'From tomorrow', value: '₹510 a day', highlight: true },
    { label: 'Left this month', value: '₹6,680' },
  ]);
  assert.equal(c.caption, '₹8,320 of ₹15,000 spent, 14 days left');
  assert.equal(
    c.a11y,
    'December budget. ₹360 left today. Use all ₹360 today and the days after drop to ₹480 a day. Daily budget ₹480. From tomorrow ₹510 a day. Left this month ₹6,680. ₹8,320 of ₹15,000 spent, 14 days left. Opens monthly budget details.',
  );
});

test('heroCopy: today is done mid-month', () => {
  const c = heroCopy(
    computeBudget({
      monthly: 10000,
      startDay: 1,
      now: ist(2026, 12, 10),
      spends: [
        { at: ist(2026, 12, 2), amount: 1000 },
        { at: ist(2026, 12, 10, 9), amount: 2000 },
      ],
    })!,
  );
  assert.equal(c.primary, "Today's done");
  assert.equal(c.sub, "You used today's ₹400. Tomorrow gets ₹330.");
  assert.deepEqual(c.cells, [
    { label: 'Daily budget', value: '₹400', highlight: true },
    { label: 'From tomorrow', value: '₹330 a day', highlight: true },
    { label: 'Left this month', value: '₹7,000' },
  ]);
  assert.equal(c.caption, '₹3,000 of ₹10,000 spent, 22 days left');
});

test('heroCopy: today is done on the last day', () => {
  const c = heroCopy(
    computeBudget({
      monthly: 10000,
      startDay: 1,
      now: ist(2026, 12, 31),
      spends: [
        { at: ist(2026, 12, 1), amount: 9000 },
        { at: ist(2026, 12, 31, 9), amount: 1000 },
      ],
    })!,
  );
  assert.equal(c.primary, "Today's done");
  assert.equal(c.sub, "You used today's ₹1,000. Tomorrow starts a fresh month.");
  assert.equal(c.caption, '₹10,000 of ₹10,000 spent, 1 day left');
});

test('heroCopy: normal last day of the period', () => {
  const c = heroCopy(
    computeBudget({
      monthly: 10000,
      startDay: 1,
      now: ist(2026, 12, 31),
      spends: [{ at: ist(2026, 12, 1), amount: 5000 }],
    })!,
  );
  assert.equal(c.primary, '₹5,000 left today');
  assert.equal(c.sub, 'Keep today under ₹5,000. Tomorrow starts a fresh month.');
  assert.deepEqual(c.cells[0], { label: 'Daily budget', value: '₹5,000', highlight: true });
  assert.deepEqual(c.cells[1], { label: 'From tomorrow', value: 'Fresh month', highlight: true });
  assert.equal(c.caption, '₹5,000 of ₹10,000 spent, 1 day left');
});

test('heroCopy: over the monthly budget', () => {
  const c = heroCopy(
    computeBudget({
      monthly: 10000,
      startDay: 1,
      now: ist(2026, 12, 20),
      spends: [{ at: ist(2026, 12, 3), amount: 10750 }],
    })!,
  );
  assert.equal(c.primary, '₹750 over this month');
  assert.equal(c.sub, 'Resets on the 1st.');
  assert.deepEqual(c.cells, [
    { label: 'Spent', value: '₹10,750' },
    { label: 'Days left', value: '12' },
  ]);
  assert.equal(c.caption, '₹10,000 budget');
});

test('heroCopy: start day 15 names the month the period starts in', () => {
  // Period 15 Dec 2026 to 14 Jan 2027: the kicker follows the start, not 5 Jan.
  const c = heroCopy(
    computeBudget({
      monthly: 10000,
      startDay: 15,
      now: ist(2027, 1, 5),
      spends: [{ at: ist(2026, 12, 20), amount: 10500 }],
    })!,
  );
  assert.equal(c.kicker, 'December budget');
  assert.equal(c.primary, '₹500 over this month');
  assert.equal(c.sub, 'Resets on the 15th.');
});

test('heroCopy: a11y string contains the primary line', () => {
  const c = heroCopy(computeBudget({ monthly: 10000, startDay: 1, now: ist(2026, 12, 19), spends: [] })!);
  assert.ok(c.a11y.includes(c.primary));
  assert.ok(c.a11y.endsWith('Opens monthly budget details.'));
});

// ---------------------------------------------------------------------------
// Monthly budget page: period label and planner copy
// ---------------------------------------------------------------------------

test('periodLabel: whole month, cross month and February', () => {
  assert.equal(periodLabel(periodFor(istDayNumber(ist(2026, 12, 15)), 1)), '1 to 31 December');
  assert.equal(periodLabel(periodFor(istDayNumber(ist(2026, 12, 19)), 15)), '15 Dec to 14 Jan');
  assert.equal(periodLabel(periodFor(istDayNumber(ist(2027, 2, 10)), 1)), '1 to 28 February');
});

test('spendQuestionCopy: nothing until there is an amount', () => {
  const n = computeBudget({ monthly: 15000, startDay: 1, now: ist(2026, 12, 18), spends: [{ at: ist(2026, 12, 10), amount: 8200 }] })!;
  assert.equal(spendQuestionCopy(n, 0), null);
  assert.equal(spendQuestionCopy(n, NaN), null);
  assert.equal(spendQuestionCopy(n, -5), null);
});

test('spendQuestionCopy: within today, the days after drop', () => {
  const n = computeBudget({ monthly: 15000, startDay: 1, now: ist(2026, 12, 18), spends: [{ at: ist(2026, 12, 10), amount: 8200 }] })!;
  const c = spendQuestionCopy(n, 200)!;
  assert.equal(c.line, 'You would have ₹280 left today.');
  assert.equal(c.strong, 'From tomorrow: ₹500 a day, down from ₹520');
  assert.equal(c.over, false);
});

test('spendQuestionCopy: more than today allows is flagged, days after still shown', () => {
  const n = computeBudget({ monthly: 15000, startDay: 1, now: ist(2026, 12, 18), spends: [{ at: ist(2026, 12, 10), amount: 8200 }] })!;
  const c = spendQuestionCopy(n, 1000)!;
  assert.equal(c.line, "That is ₹520 more than today's budget.");
  assert.equal(c.over, true);
  assert.match(c.strong ?? '', /^From tomorrow: ₹\d[\d,]* a day, down from ₹520$/);
});

test('spendQuestionCopy: would take the month over', () => {
  const n = computeBudget({ monthly: 15000, startDay: 1, now: ist(2026, 12, 18), spends: [{ at: ist(2026, 12, 10), amount: 14500 }] })!;
  const c = spendQuestionCopy(n, 1000)!;
  assert.equal(c.line, 'That would put the month ₹500 over budget.');
  assert.equal(c.strong, null);
  assert.equal(c.over, true);
});

test('spendQuestionCopy: month already over', () => {
  const n = computeBudget({ monthly: 15000, startDay: 1, now: ist(2026, 12, 25), spends: [{ at: ist(2026, 12, 10), amount: 15800 }] })!;
  const c = spendQuestionCopy(n, 300)!;
  assert.equal(c.line, 'You are already over budget. This makes it ₹1,100 over.');
  assert.equal(c.over, true);
});

test('spendQuestionCopy: last day has no days after', () => {
  const n = computeBudget({ monthly: 10000, startDay: 1, now: ist(2026, 12, 31), spends: [{ at: ist(2026, 12, 1), amount: 5000 }] })!;
  const c = spendQuestionCopy(n, 1000)!;
  assert.equal(c.line, 'You would have ₹4,000 left today.');
  assert.equal(c.strong, null);
});

test('heroCopy: the daily numbers move with spending (spend more today, tomorrow drops)', () => {
  const base = { monthly: 15000, startDay: 1, now: ist(2026, 12, 18) };
  const before = [{ at: ist(2026, 12, 10), amount: 8200 }];
  const calm = heroCopy(computeBudget({ ...base, spends: [...before, { at: ist(2026, 12, 18, 9), amount: 100 }] })!);
  const heavy = heroCopy(computeBudget({ ...base, spends: [...before, { at: ist(2026, 12, 18, 9), amount: 900 }] })!);
  // Same daily budget (set by what was spent before today)...
  assert.equal(calm.cells[0].value, heavy.cells[0].value);
  // ...but spending today lowers what each later day gets: (15000-8300)/13 -> 510, (15000-9100)/13 -> 450.
  assert.equal(calm.cells[1].value, '₹510 a day');
  assert.equal(heavy.cells[1].value, '₹450 a day');
  const earlier = heroCopy(computeBudget({ ...base, spends: [{ at: ist(2026, 12, 10), amount: 9500 }] })!);
  // Spending more on earlier days lowers the daily budget.
  assert.notEqual(earlier.cells[0].value, calm.cells[0].value);
});

test('heroCopy: from tomorrow moves with spending even while today is under budget', () => {
  const base = { monthly: 15000, startDay: 1 };
  const before = [{ at: ist(2026, 12, 5), amount: 8200 }];
  const morning = heroCopy(computeBudget({ ...base, now: ist(2026, 12, 18, 8), spends: before })!);
  const evening = heroCopy(
    computeBudget({ ...base, now: ist(2026, 12, 18, 21), spends: [...before, { at: ist(2026, 12, 18, 13), amount: 120 }] })!,
  );
  // Daily budget is set by earlier days only: 6800 / 14 -> 480 both times.
  assert.equal(morning.cells[0].value, '₹480');
  assert.equal(evening.cells[0].value, '₹480');
  // From tomorrow follows today's spending: 6800 / 13 -> 520, then 6680 / 13 -> 510.
  assert.equal(morning.cells[1].value, '₹520 a day');
  assert.equal(evening.cells[1].value, '₹510 a day');
  // And it is not just a copy of the daily budget.
  assert.notEqual(morning.cells[1].value, `${morning.cells[0].value} a day`);
});

test('heroCopy: sub-line says only "Keep today under" when using the rest of today would not change the days after', () => {
  // 1 Dec, 31 days: allowance 10000/31 = 322.58 -> 320; 300 spent leaves 22.58 -> 20.
  // From tomorrow 9700/30 = 323.3 -> 320; if all used (10000 - 322.58)/30 = 322.58 -> 320. Same figure.
  const c = heroCopy(
    computeBudget({ monthly: 10000, startDay: 1, now: ist(2026, 12, 1, 20), spends: [{ at: ist(2026, 12, 1, 9), amount: 300 }] })!,
  );
  assert.equal(c.primary, '₹20 left today');
  assert.equal(c.sub, 'Keep today under ₹20.');
  assert.deepEqual(c.cells[1], { label: 'From tomorrow', value: '₹320 a day', highlight: true });
});

test('istDayStartMs is 00:00 IST and brackets the period (personal card window)', () => {
  const day = istDayNumber(new Date('2026-12-05T10:00:00Z'));
  const period = periodFor(day, 25);
  assert.equal(new Date(istDayStartMs(period.startDay)).toISOString(), '2026-11-24T18:30:00.000Z');
  assert.equal(new Date(istDayStartMs(period.endDay + 1)).toISOString(), '2026-12-24T18:30:00.000Z');
  assert.equal(period.daysTotal, 30);
});
