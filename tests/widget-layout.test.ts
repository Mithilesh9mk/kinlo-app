/**
 * Widget layout buckets (lib/widgetLayout.ts) and the budget payload
 * (lib/widgetPayload.ts). Run with:
 *   npx tsx --test tests/widget-layout.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { widgetLayoutFor } from '../lib/widgetLayout';
import { budgetWidgetPayload } from '../lib/widgetPayload';
import { computeBudget } from '../lib/budget';

test('widgetLayoutFor: width buckets at short heights', () => {
  assert.equal(widgetLayoutFor(110, 50), 'mini');
  assert.equal(widgetLayoutFor(179, 70), 'mini');
  assert.equal(widgetLayoutFor(180, 70), 'row');
  assert.equal(widgetLayoutFor(250, 70), 'row');
  assert.equal(widgetLayoutFor(319, 109), 'row');
  assert.equal(widgetLayoutFor(320, 70), 'wide');
  assert.equal(widgetLayoutFor(400, 109), 'wide');
});

test('widgetLayoutFor: tall needs height >= 110 and width >= 180', () => {
  assert.equal(widgetLayoutFor(250, 109), 'row');
  assert.equal(widgetLayoutFor(250, 110), 'tall');
  assert.equal(widgetLayoutFor(180, 110), 'tall');
  assert.equal(widgetLayoutFor(179, 110), 'mini');
  assert.equal(widgetLayoutFor(110, 110), 'mini');
  assert.equal(widgetLayoutFor(110, 220), 'mini');
  assert.equal(widgetLayoutFor(400, 220), 'tall');
});

test('widgetLayoutFor: unknown size falls back to row', () => {
  assert.equal(widgetLayoutFor(NaN, 70), 'row');
  assert.equal(widgetLayoutFor(250, Infinity), 'row');
});

// 15 Mar 2026, 10:00 IST. Budget Rs 30,000 from the 1st.
const NOW = new Date('2026-03-15T04:30:00Z');
const numbers = (spends: { at: string; amount: number }[], monthly = 30000) =>
  computeBudget({ monthly, startDay: 1, now: NOW, spends });

test('budgetWidgetPayload: none', () => {
  const p = budgetWidgetPayload(null, NOW);
  assert.deepEqual(p, {
    v: 1, state: 'none', leftMonth: 0, overBy: 0, leftToday: 0, todayDone: false, periodEndDay: 0, writtenAt: NOW.getTime(),
  });
});

test('budgetWidgetPayload: ok', () => {
  const n = numbers([{ at: '2026-03-05T06:00:00Z', amount: 5000.4 }]);
  const p = budgetWidgetPayload(n, NOW);
  assert.equal(p.state, 'ok');
  assert.equal(p.leftMonth, 25000);
  assert.equal(p.overBy, 0);
  assert.equal(p.leftToday, n.leftToday);
  assert.equal(p.todayDone, false);
  assert.equal(p.periodEndDay, n.period.endDay);
  assert.equal(p.writtenAt, NOW.getTime());
});

test('budgetWidgetPayload: over', () => {
  const n = numbers([{ at: '2026-03-05T06:00:00Z', amount: 31200 }]);
  const p = budgetWidgetPayload(n, NOW.getTime());
  assert.equal(p.state, 'over');
  assert.equal(p.leftMonth, 0);
  assert.equal(p.overBy, 1200);
  assert.equal(p.todayDone, true);
});

test('budgetWidgetPayload: today done but month not over', () => {
  // Spend most of the daily allowance today.
  const n = numbers([{ at: NOW.toISOString(), amount: 5000 }]);
  const p = budgetWidgetPayload(n, NOW);
  assert.equal(p.state, 'ok');
  assert.equal(p.todayDone, true);
  assert.equal(p.leftToday, 0);
  assert.equal(p.leftMonth, 25000);
});
