/**
 * An expense confirmed from a phone payment is a normal confirmed personal
 * row (source 'sms'), so the monthly budget must count it like any other.
 *   npx tsx --test tests/sms-budget-link.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeBudget } from '../lib/budget';

const ist = (y: number, m: number, d: number, h = 12) => new Date(Date.UTC(y, m - 1, d, h, 0) - 19_800_000);

const base = { monthly: 10000, startDay: 1, now: ist(2026, 12, 19) };
const earlier = { at: ist(2026, 12, 5), amount: 6300 };

test('an SMS-added spend today lowers left today, tomorrow and the month bar', () => {
  const before = computeBudget({ ...base, spends: [earlier] })!;
  const after = computeBudget({ ...base, spends: [earlier, { at: ist(2026, 12, 19, 9), amount: 250 }] })!;
  assert.ok(after.leftToday < before.leftToday);
  assert.ok(after.tomorrow < before.tomorrow);
  assert.equal(after.spentTotal, before.spentTotal + 250);
  assert.ok(after.spentTotal / 10000 > before.spentTotal / 10000);
});

test('an SMS spend from earlier in the month changes the daily allowance, not today spend', () => {
  const before = computeBudget({ ...base, spends: [earlier] })!;
  const after = computeBudget({ ...base, spends: [earlier, { at: ist(2026, 12, 10), amount: 700 }] })!;
  assert.equal(after.spentTotal, before.spentTotal + 700);
  assert.ok(after.dailyAllowance < before.dailyAllowance);
});

test('the budget query does not filter personal rows by source, so source sms counts', () => {
  const src = readFileSync(new URL('../lib/budgets.ts', import.meta.url), 'utf8');
  const personal = src.slice(src.indexOf(".from('personal_transactions')"), src.indexOf('if (txError) throw'));
  assert.ok(personal.includes(".eq('status', 'confirmed')"));
  assert.ok(!/\.(eq|neq|in)\('source'/.test(personal));
});
