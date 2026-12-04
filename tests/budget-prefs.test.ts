import { test } from 'node:test';
import assert from 'node:assert/strict';

// budgetPrefs imports AsyncStorage, which only exists in the app runtime. Stub it for the pure helpers.
const Module = require('node:module');
const origLoad = Module._load;
Module._load = function (request: string, ...rest: unknown[]) {
  if (request === '@react-native-async-storage/async-storage') {
    return { default: { getItem: async () => null, setItem: async () => {} } };
  }
  return origLoad.call(this, request, ...rest);
};
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { applySplitPref, shouldShowSplitHint, SPLIT_HINT_MAX_SHOWS } = require('../lib/budgetPrefs');

test('hint shows for the first few visits while the setting is off', () => {
  for (let shown = 0; shown < SPLIT_HINT_MAX_SHOWS; shown++) assert.equal(shouldShowSplitHint(shown, false), true);
  assert.equal(shouldShowSplitHint(SPLIT_HINT_MAX_SHOWS, false), false);
});

test('hint never shows when the setting is on or the count is bad', () => {
  assert.equal(shouldShowSplitHint(0, true), false);
  assert.equal(shouldShowSplitHint(NaN, false), false);
});

test('split shares are dropped when off, kept when on', () => {
  const spends = [
    { id: 'p1', kind: 'personal' as const },
    { id: 's1', kind: 'split' as const },
  ];
  assert.deepEqual(applySplitPref(spends, false).map((s: { id: string }) => s.id), ['p1']);
  assert.equal(applySplitPref(spends, true).length, 2);
  assert.equal(spends.length, 2);
});
