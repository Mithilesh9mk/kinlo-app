/**
 * Home refetch gate — lib/dataFreshness.ts
 *
 * Run with:
 *
 *   npx tsx --test tests/data-freshness.test.ts
 */
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  markDataChanged,
  markFetched,
  shouldRefetch,
  getDataVersion,
  resetDataFreshness,
} from '../lib/dataFreshness';

beforeEach(() => resetDataFreshness());

test('first use always refetches', () => {
  assert.equal(shouldRefetch('home'), true);
});

test('a fresh load is not refetched within the window', () => {
  markFetched('home', undefined, 1000);
  assert.equal(shouldRefetch('home', 30000, 1000 + 29999), false);
});

test('a load older than the window is refetched', () => {
  markFetched('home', undefined, 1000);
  assert.equal(shouldRefetch('home', 30000, 1000 + 30000), true);
});

test('a change since the last load forces a refetch', () => {
  markFetched('home', undefined, 1000);
  markDataChanged(1500);
  assert.equal(shouldRefetch('home', 30000, 2000), true);
});

test('a load recorded after the change is fresh again', () => {
  markDataChanged(1000);
  markFetched('home', undefined, 2000);
  assert.equal(shouldRefetch('home', 30000, 3000), false);
});

test('a change that lands mid-load still invalidates it', () => {
  const started = getDataVersion();
  markDataChanged(1500);
  markFetched('home', started, 2000);
  assert.equal(shouldRefetch('home', 30000, 2500), true);
});

test('keys are independent', () => {
  markFetched('home', undefined, 1000);
  assert.equal(shouldRefetch('other', 30000, 1001), true);
  assert.equal(shouldRefetch('home', 30000, 1001), false);
});

test('a load that started before a reset is never fresh afterwards', () => {
  const started = getDataVersion();
  resetDataFreshness();
  markFetched('home', started, 2000);
  assert.equal(shouldRefetch('home', 30000, 2001), true);
});

test('reset never moves the version backwards', () => {
  markDataChanged(1000);
  const before = getDataVersion();
  resetDataFreshness();
  assert.ok(getDataVersion() > before);
});
