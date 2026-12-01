/**
 * Run with: npx tsx --test tests/expense-description.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveDescription, fallbackDescription } from '../lib/categories';

test('a typed description is returned unchanged, not trimmed', () => {
  assert.equal(resolveDescription('Dinner', 'food'), 'Dinner');
  assert.equal(resolveDescription('  Dinner ', 'food'), '  Dinner ');
});

test('blank description falls back to the category label or Expense', () => {
  for (const blank of ['', '   ']) {
    assert.equal(resolveDescription(blank, 'food'), 'Food');
    assert.equal(resolveDescription(blank, 'utilities'), 'Utilities');
    assert.equal(resolveDescription(blank, 'travel'), 'Travel');
    assert.equal(resolveDescription(blank, 'home'), 'Home');
    assert.equal(resolveDescription(blank, 'other'), 'Expense');
    assert.equal(resolveDescription(blank, ''), 'Expense');
    assert.equal(resolveDescription(blank, 'Groceries'), 'Groceries');
  }
  assert.equal(resolveDescription(undefined, undefined), 'Expense');
  assert.equal(fallbackDescription(null), 'Expense');
});
