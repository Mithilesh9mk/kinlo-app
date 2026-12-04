/**
 * "Count my share of splits" rules (lib/splitPrefsCore.ts). Run with:
 *   npx tsx --test tests/split-prefs.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { applySplitSetting, shouldShowSplitNudge, SPLIT_NUDGE_VISITS } from '../lib/splitPrefsCore';

const spends = [
  { id: 'p-1', kind: 'personal', amount: 249.74 },
  { id: 's-1', kind: 'split', amount: 1065.26 },
  { id: 'p-2', kind: 'personal', amount: 685 },
];

test('off (the default): only personal expenses count', () => {
  const out = applySplitSetting(spends, false);
  assert.deepEqual(out.map((s) => s.id), ['p-1', 'p-2']);
  assert.equal(Math.round(out.reduce((a, s) => a + s.amount, 0) * 100) / 100, 934.74);
});

test('on: split shares count too, input untouched', () => {
  const out = applySplitSetting(spends, true);
  assert.equal(out.length, 3);
  assert.notEqual(out, spends);
  assert.equal(Math.round(out.reduce((a, s) => a + s.amount, 0) * 100) / 100, 2000);
});

test('nudge shows for the first visits only, never once the setting is on', () => {
  assert.equal(SPLIT_NUDGE_VISITS, 4);
  assert.equal(shouldShowSplitNudge(0, false), true);
  assert.equal(shouldShowSplitNudge(3, false), true);
  assert.equal(shouldShowSplitNudge(4, false), false);
  assert.equal(shouldShowSplitNudge(0, true), false);
  assert.equal(shouldShowSplitNudge(Number.NaN, false), true);
});
