/**
 * Expense filter and sort maths. lib/expenseFilters.ts
 *
 * Run with:
 *
 *   npx tsx --test tests/expense-filters.test.ts
 *
 * Dates are built with the local-time constructor, matching the module, so
 * these pass in any timezone.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FILTER,
  activeFilterCount,
  categoryCounts,
  dateRange,
  describeFilter,
  filterRows,
  sortRows,
  type ExpenseFilter,
  type RowFacts,
} from '../lib/expenseFilters';

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).getTime();
const facts = (r: RowFacts) => r;
const row = (category: string, amount: number, when: number): RowFacts => ({ category, amount, at: when });

test('dateRange this month', () => {
  const r = dateRange('this_month', new Date(2026, 5, 15));
  assert.equal(r.from, new Date(2026, 5, 1).getTime());
  assert.equal(r.to, new Date(2026, 6, 1).getTime());
});

test('dateRange last month', () => {
  const r = dateRange('last_month', new Date(2026, 5, 15));
  assert.equal(r.from, new Date(2026, 4, 1).getTime());
  assert.equal(r.to, new Date(2026, 5, 1).getTime());
});

test('dateRange last 3 months covers this month and the two before', () => {
  const r = dateRange('last_3_months', new Date(2026, 5, 15));
  assert.equal(r.from, new Date(2026, 3, 1).getTime());
  assert.equal(r.to, new Date(2026, 6, 1).getTime());
});

test('dateRange in January rolls back into the previous year', () => {
  const jan = new Date(2027, 0, 20);
  assert.equal(dateRange('last_month', jan).from, new Date(2026, 11, 1).getTime());
  assert.equal(dateRange('last_month', jan).to, new Date(2027, 0, 1).getTime());
  assert.equal(dateRange('last_3_months', jan).from, new Date(2026, 10, 1).getTime());
  assert.equal(dateRange('this_month', jan).to, new Date(2027, 1, 1).getTime());
});

test('dateRange all is unbounded', () => {
  assert.deepEqual(dateRange('all', new Date(2026, 5, 15)), { from: null, to: null });
});

test('filterRows: empty categories keeps every category', () => {
  const rows = [row('food', 1, at(2026, 5, 2)), row('travel', 2, at(2026, 5, 3)), row('', 3, at(2026, 5, 4))];
  const out = filterRows(rows, facts, { categories: [], date: 'all' }, new Date(2026, 5, 15));
  assert.equal(out.length, 3);
});

test('filterRows: empty category string counts as other', () => {
  const rows = [row('', 1, at(2026, 5, 2)), row('other', 2, at(2026, 5, 3)), row('food', 3, at(2026, 5, 4))];
  const out = filterRows(rows, facts, { categories: ['other'], date: 'all' }, new Date(2026, 5, 15));
  assert.deepEqual(out.map((r) => r.amount), [1, 2]);
});

test('filterRows: date edges, 1st 00:00 inclusive and next month 1st exclusive', () => {
  const now = new Date(2026, 5, 15);
  const rows = [
    row('food', 1, new Date(2026, 5, 1, 0, 0, 0).getTime()),
    row('food', 2, new Date(2026, 4, 31, 23, 59, 59).getTime()),
    row('food', 3, new Date(2026, 6, 1, 0, 0, 0).getTime()),
    row('food', 4, new Date(2026, 5, 30, 23, 59, 59).getTime()),
  ];
  const out = filterRows(rows, facts, { categories: [], date: 'this_month' }, now);
  assert.deepEqual(out.map((r) => r.amount), [1, 4]);
});

test('sortRows: newest and oldest', () => {
  const rows = [row('a', 5, 200), row('b', 1, 100), row('c', 9, 300)];
  assert.deepEqual(sortRows(rows, facts, 'newest').map((r) => r.at), [300, 200, 100]);
  assert.deepEqual(sortRows(rows, facts, 'oldest').map((r) => r.at), [100, 200, 300]);
});

test('sortRows: highest and lowest by amount', () => {
  const rows = [row('a', 5, 200), row('b', 1, 100), row('c', 9, 300)];
  assert.deepEqual(sortRows(rows, facts, 'highest').map((r) => r.amount), [9, 5, 1]);
  assert.deepEqual(sortRows(rows, facts, 'lowest').map((r) => r.amount), [1, 5, 9]);
});

test('sortRows: amount ties break newest first, then keep input order', () => {
  const rows = [row('a', 5, 100), row('b', 5, 300), row('c', 5, 200), row('d', 5, 300)];
  assert.deepEqual(sortRows(rows, facts, 'highest').map((r) => r.category), ['b', 'd', 'c', 'a']);
  assert.deepEqual(sortRows(rows, facts, 'lowest').map((r) => r.category), ['b', 'd', 'c', 'a']);
});

test('sortRows: equal timestamps keep input order (stable)', () => {
  const rows = [row('a', 1, 100), row('b', 2, 100), row('c', 3, 100)];
  assert.deepEqual(sortRows(rows, facts, 'newest').map((r) => r.category), ['a', 'b', 'c']);
});

test('sortRows: NaN amount is treated as 0', () => {
  const rows = [row('a', NaN, 100), row('b', 5, 200), row('c', -1, 300)];
  assert.deepEqual(sortRows(rows, facts, 'highest').map((r) => r.category), ['b', 'a', 'c']);
  assert.deepEqual(sortRows(rows, facts, 'lowest').map((r) => r.category), ['c', 'a', 'b']);
});

test('categoryCounts: count desc then name asc, empty becomes other', () => {
  const rows = ['travel', 'food', '', 'food', 'home', 'travel', 'other'];
  assert.deepEqual(categoryCounts(rows, (c) => c), [
    { category: 'food', count: 2 },
    { category: 'other', count: 2 },
    { category: 'travel', count: 2 },
    { category: 'home', count: 1 },
  ]);
});

test('activeFilterCount with and without ignoreDate', () => {
  const f: ExpenseFilter = { categories: ['food'], sort: 'lowest', date: 'last_month' };
  assert.equal(activeFilterCount(f), 3);
  assert.equal(activeFilterCount(f, { ignoreDate: true }), 2);
  assert.equal(activeFilterCount(DEFAULT_FILTER), 0);
});

test('describeFilter strings', () => {
  const labelOf = (c: string) => ({ food: 'Food', travel: 'Travel', home: 'Home' })[c] ?? c;
  assert.equal(
    describeFilter({ categories: ['food', 'travel'], sort: 'highest', date: 'last_month' }, labelOf),
    'Food, Travel, Highest amount, Last month',
  );
  assert.equal(
    describeFilter({ categories: ['food', 'travel', 'home'], sort: 'newest', date: 'all' }, labelOf),
    'Food, Travel +1',
  );
  assert.equal(
    describeFilter({ categories: ['food'], sort: 'newest', date: 'this_month' }, labelOf, { ignoreDate: true }),
    'Food',
  );
  assert.equal(describeFilter(DEFAULT_FILTER, labelOf), '');
});

test('inputs are not mutated', () => {
  const rows = [row('b', 2, 200), row('a', 1, 100), row('c', 3, 300)];
  const filter: ExpenseFilter = { categories: ['a', 'b'], sort: 'highest', date: 'all' };
  const snapshot = structuredClone({ rows, filter });
  filterRows(rows, facts, filter, new Date(2026, 5, 15));
  sortRows(rows, facts, 'lowest');
  categoryCounts(rows, (r) => r.category);
  activeFilterCount(filter);
  describeFilter(filter, (c) => c);
  assert.deepEqual({ rows, filter }, snapshot);
});
