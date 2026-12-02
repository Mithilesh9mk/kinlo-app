import test from 'node:test';
import assert from 'node:assert/strict';
import { chunk, newestFirstIds, HISTORY_PAGE_SIZE } from '../lib/historyPaging';

test('chunk splits into fixed-size pieces', () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunk([], 3), []);
});

test('newestFirstIds orders newest first and drops duplicates', () => {
  const ids = newestFirstIds([
    { id: 'a', created_at: '2026-01-01T00:00:00Z' },
    { id: 'b', created_at: '2026-03-01T00:00:00Z' },
    { id: 'a', created_at: '2026-01-01T00:00:00Z' },
    { id: 'c', created_at: '2026-02-01T00:00:00Z' },
  ]);
  assert.deepEqual(ids, ['b', 'c', 'a']);
});

test('page size is 50', () => {
  assert.equal(HISTORY_PAGE_SIZE, 50);
});
