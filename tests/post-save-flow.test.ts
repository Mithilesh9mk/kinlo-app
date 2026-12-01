/**
 * Run with: npx tsx --test tests/post-save-flow.test.ts
 *
 * The path under test: Add expense -> Save -> success. Save is issued from the
 * first route of the modal stack, so the sequence after the row is saved must
 * always reach exactly one navigation, whatever the balance refresh does.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runPostSave, withTimeout, TimeoutError } from '../lib/postSaveFlow';

function harness(refresh: () => Promise<unknown>) {
  const log: string[] = [];
  return {
    log,
    steps: {
      closeSheets: () => log.push('closeSheets'),
      discardDraft: () => log.push('discardDraft'),
      refresh: () => { log.push('refresh'); return refresh(); },
      navigate: () => log.push('navigate:/expense/success'),
      reset: () => log.push('reset'),
      timeoutMs: 30,
    },
  };
}

test('a saved expense navigates once to success, with sheets closed first and reset after', async () => {
  const h = harness(async () => {});
  await runPostSave(h.steps);
  assert.deepEqual(h.log, ['closeSheets', 'discardDraft', 'refresh', 'navigate:/expense/success', 'reset']);
});

test('the form reset does not trigger a second navigation', async () => {
  const h = harness(async () => {});
  await runPostSave(h.steps);
  assert.equal(h.log.filter(l => l.startsWith('navigate')).length, 1);
  assert.equal(h.log.indexOf('reset'), h.log.length - 1);
});

test('a refresh that never settles still navigates', async () => {
  const h = harness(() => new Promise(() => {}));
  const origWarn = console.warn; console.warn = () => {};
  try { await runPostSave(h.steps); } finally { console.warn = origWarn; }
  assert.deepEqual(h.log.filter(l => l.startsWith('navigate')), ['navigate:/expense/success']);
  assert.equal(h.log.at(-1), 'reset');
});

test('a refresh that throws still navigates', async () => {
  const h = harness(async () => { throw new Error('offline'); });
  const origWarn = console.warn; console.warn = () => {};
  try { await runPostSave(h.steps); } finally { console.warn = origWarn; }
  assert.equal(h.log.filter(l => l.startsWith('navigate')).length, 1);
});

test('withTimeout rejects a hung call and passes through a fast one', async () => {
  await assert.rejects(withTimeout(new Promise(() => {}), 20, 'record_expense'), TimeoutError);
  assert.equal(await withTimeout(Promise.resolve(7), 20, 'x'), 7);
  await assert.rejects(withTimeout(Promise.reject(new Error('boom')), 20, 'x'), /boom/);
});
