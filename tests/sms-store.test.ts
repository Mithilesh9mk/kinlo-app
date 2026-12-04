/**
 * SMS suggestion state (lib/sms/storeCore.ts) and matching (lib/sms/match.ts).
 *   npx tsx --test tests/sms-store.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, addScanned, markHandled, restoreWaiting, waitingSuggestions, pruneState,
  setSplitAttempt, rememberPayeeCategory, categoryFor, MAX_ENTRIES, WAITING_DAYS, HANDLED_DAYS,
} from '../lib/sms/storeCore';
import { findLikelyMatch, findMatchSavedSince } from '../lib/sms/match';
import type { ParsedPayment } from '../lib/sms/types';

const NOW = Date.UTC(2026, 11, 4, 6, 0);
const DAY = 86_400_000;
const p = (id: string, daysAgo = 0, over: Partial<ParsedPayment> = {}): ParsedPayment => ({
  sourceRef: id, amount: 100, payee: 'Swiggy', occurredAt: new Date(NOW - daysAgo * DAY).toISOString(),
  bank: 'HDFC Bank', kind: 'upi', ref: null, suggestedCategory: 'food', ...over,
});

test('adds new payments as waiting, newest first', () => {
  const r = addScanned(emptyState(), [p('a', 2), p('b', 0), p('c', 1)], NOW);
  assert.equal(r.added, 3);
  assert.deepEqual(waitingSuggestions(r.state).map((s) => s.id), ['b', 'c', 'a']);
});

test('a re-scan never brings back a handled or waiting payment', () => {
  let s = addScanned(emptyState(), [p('a'), p('b')], NOW).state;
  s = markHandled(s, 'a', 'skipped', NOW);
  const r = addScanned(s, [p('a'), p('b'), p('c')], NOW);
  assert.equal(r.added, 1);
  assert.deepEqual(waitingSuggestions(r.state).map((x) => x.id).sort(), ['b', 'c']);
});

test('undo restores a handled suggestion to waiting', () => {
  let s = addScanned(emptyState(), [p('a')], NOW).state;
  s = markHandled(s, 'a', 'added', NOW);
  assert.equal(waitingSuggestions(s).length, 0);
  s = restoreWaiting(s, 'a');
  assert.equal(waitingSuggestions(s).length, 1);
  assert.equal(s.suggestions[0].handledAt, undefined);
});

test('payments older than 30 days are ignored and waiting ones expire', () => {
  assert.equal(addScanned(emptyState(), [p('old', WAITING_DAYS + 1)], NOW).added, 0);
  const s = addScanned(emptyState(), [p('a', WAITING_DAYS - 1)], NOW).state;
  assert.equal(pruneState(s, NOW + 3 * DAY).suggestions.length, 0);
});

test('handled ids are remembered for 60 days, then dropped', () => {
  let s = addScanned(emptyState(), [p('a', 1)], NOW).state;
  s = markHandled(s, 'a', 'added', NOW);
  assert.equal(pruneState(s, NOW + (HANDLED_DAYS - 1) * DAY).suggestions.length, 1);
  assert.equal(pruneState(s, NOW + (HANDLED_DAYS + 1) * DAY).suggestions.length, 0);
});

test('cap of 300 keeps waiting suggestions before handled ones', () => {
  const many = Array.from({ length: 320 }, (_, i) => p(`id${i}`, 0, { occurredAt: new Date(NOW - i * 60_000).toISOString() }));
  let s = addScanned(emptyState(), many.slice(0, 20), NOW).state;
  for (let i = 0; i < 20; i++) s = markHandled(s, `id${i}`, 'skipped', NOW);
  const r = addScanned(s, many.slice(20), NOW).state;
  assert.ok(r.suggestions.length <= MAX_ENTRIES);
  assert.equal(waitingSuggestions(r).length, 300);
});

test('split attempt is cleared when that suggestion is handled', () => {
  let s = addScanned(emptyState(), [p('a')], NOW).state;
  s = setSplitAttempt(s, 'a', NOW);
  assert.equal(s.splitAttempt?.id, 'a');
  s = markHandled(s, 'a', 'added', NOW);
  assert.equal(s.splitAttempt, null);
});

test('payee category memory beats the parser hint', () => {
  const map = rememberPayeeCategory({}, 'Swiggy', 'Treats');
  assert.equal(categoryFor(map, { payee: 'swiggy', suggestedCategory: 'food' }), 'Treats');
  assert.equal(categoryFor({}, { payee: 'Swiggy', suggestedCategory: 'food' }), 'food');
  assert.equal(categoryFor({}, { payee: null, suggestedCategory: null }), 'other');
});

// -- matching ------------------------------------------------------------------

const rec = (id: string, amount: number, daysAgo: number, kind: 'personal' | 'split' | 'settlement' = 'personal', createdAtMs?: number) => ({
  id, amount, at: new Date(NOW - daysAgo * DAY).toISOString(), label: 'Dinner', kind,
  createdAt: createdAtMs ? new Date(createdAtMs).toISOString() : undefined,
});

test('match: same amount within a day, across kinds', () => {
  const s = { amount: 1200, occurredAt: new Date(NOW).toISOString() };
  assert.equal(findLikelyMatch(s, [rec('x', 1200, 0, 'split')])?.id, 'x');
  assert.equal(findLikelyMatch(s, [rec('x', 1200, 1, 'settlement')])?.id, 'x');
  assert.equal(findLikelyMatch(s, [rec('x', 1200, 0, 'personal')])?.id, 'x');
});

test('match: different amount or more than a day apart does not match', () => {
  const s = { amount: 1200, occurredAt: new Date(NOW).toISOString() };
  assert.equal(findLikelyMatch(s, [rec('x', 1300, 0)]), null);
  assert.equal(findLikelyMatch(s, [rec('x', 1200, 3)]), null);
  assert.equal(findLikelyMatch(s, []), null);
});

test('match: prefers the closest day', () => {
  const s = { amount: 100, occurredAt: new Date(NOW).toISOString() };
  assert.equal(findLikelyMatch(s, [rec('far', 100, 1), rec('near', 100, 0)])?.id, 'near');
});

test('match: only records saved after the Split was tapped count as finished', () => {
  const s = { amount: 100, occurredAt: new Date(NOW).toISOString() };
  const before = rec('old', 100, 0, 'split', NOW - 60_000);
  const after = rec('new', 100, 0, 'split', NOW + 60_000);
  assert.equal(findMatchSavedSince(s, [before], NOW), null);
  assert.equal(findMatchSavedSince(s, [before, after], NOW)?.id, 'new');
});
