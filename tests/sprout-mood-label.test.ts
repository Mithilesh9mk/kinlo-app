/**
 * Sprout mood chip and cheer-up copy: run with
 * npx tsx --test tests/sprout-mood-label.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  moodLabel,
  isQuietMood,
  CHEER_UP_TITLE,
  CHEER_UP_BODY,
  CHEER_UP_BUTTON,
  todayBreakdown,
  todayTotal,
} from '../lib/sprout/moodLabel';
import { QUIET_MOODS, type SproutMood } from '../lib/sprout/model';

// Record over every mood: adding a mood to the union without a row fails to compile.
const ALL: Record<SproutMood, true> = {
  idle: true,
  celebrate: true,
  curious: true,
  proud: true,
  welcomeBack: true,
  sleepy: true,
  growing: true,
  droopy: true,
  sad: true,
  grumpy: true,
  revived: true,
};
const ALL_MOODS = Object.keys(ALL) as SproutMood[];

const GUILT_WORDS = [
  'miss', 'forgot', 'lonely', 'neglect', 'sorry', 'abandon', 'ignore', 'disappoint', 'let down', 'guilt',
];

test('every mood has a non-empty chip label', () => {
  for (const mood of ALL_MOODS) {
    const label = moodLabel(mood);
    assert.equal(typeof label, 'string', mood);
    assert.ok(label.trim().length > 0, `empty label for ${mood}`);
  }
});

test('quiet moods are exactly droopy, sad and grumpy', () => {
  assert.deepEqual([...QUIET_MOODS].sort(), ['droopy', 'grumpy', 'sad']);
  for (const mood of ALL_MOODS) {
    assert.equal(isQuietMood(mood), ['droopy', 'grumpy', 'sad'].includes(mood), mood);
  }
});

test('no chip label or cheer-up copy uses guilt words', () => {
  const texts = [
    ...ALL_MOODS.map((m) => moodLabel(m)),
    CHEER_UP_TITLE,
    CHEER_UP_BODY,
    CHEER_UP_BUTTON,
  ];
  for (const text of texts) {
    const lower = text.toLowerCase();
    for (const w of GUILT_WORDS) {
      assert.equal(lower.includes(w), false, `"${text}" contains guilt word "${w}"`);
    }
  }
});

test('todayTotal adds the four counts', () => {
  assert.equal(todayTotal({ expenses: 0, settlements: 0, scans: 0, friends: 0 }), 0);
  assert.equal(todayTotal({ expenses: 2, settlements: 1, scans: 3, friends: 4 }), 10);
});

test('todayBreakdown: all zero says a fresh day', () => {
  assert.equal(todayBreakdown({ expenses: 0, settlements: 0, scans: 0, friends: 0 }), 'A fresh day');
});

test('todayBreakdown: mixed non-zero parts, in order, joined by comma', () => {
  assert.equal(
    todayBreakdown({ expenses: 2, settlements: 1, scans: 0, friends: 0 }),
    '2 expenses, 1 settle-up',
  );
  assert.equal(
    todayBreakdown({ expenses: 0, settlements: 2, scans: 1, friends: 3 }),
    '2 settle-ups, 1 receipt scanned, 3 friends added',
  );
});

test('todayBreakdown: singular and plural forms', () => {
  assert.equal(todayBreakdown({ expenses: 1, settlements: 0, scans: 0, friends: 0 }), '1 expense');
  assert.equal(todayBreakdown({ expenses: 2, settlements: 0, scans: 0, friends: 0 }), '2 expenses');
  assert.equal(todayBreakdown({ expenses: 0, settlements: 1, scans: 0, friends: 0 }), '1 settle-up');
  assert.equal(todayBreakdown({ expenses: 0, settlements: 2, scans: 0, friends: 0 }), '2 settle-ups');
  assert.equal(todayBreakdown({ expenses: 0, settlements: 0, scans: 1, friends: 0 }), '1 receipt scanned');
  assert.equal(todayBreakdown({ expenses: 0, settlements: 0, scans: 2, friends: 0 }), '2 receipts scanned');
  assert.equal(todayBreakdown({ expenses: 0, settlements: 0, scans: 0, friends: 1 }), '1 friend added');
  assert.equal(todayBreakdown({ expenses: 0, settlements: 0, scans: 0, friends: 2 }), '2 friends added');
});
