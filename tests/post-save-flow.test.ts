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

function harness(refresh: () => Promise<unknown>, navigateThrows = false) {
  const log: string[] = [];
  return {
    log,
    steps: {
      closeSheets: () => log.push('closeSheets'),
      discardDraft: () => log.push('discardDraft'),
      refresh: () => { log.push('refresh'); return refresh(); },
      navigate: () => { log.push('navigate:/expense/success'); if (navigateThrows) throw new Error('nav failed'); },
      fallbackNavigate: () => { log.push('fallback:/'); },
      reset: () => log.push('reset'),
      timeoutMs: 30,
    },
  };
}

test('a saved expense navigates once to success, with sheets closed first and reset after', async () => {
  const h = harness(async () => {});
  await runPostSave(h.steps);
  assert.deepEqual(h.log, ['closeSheets', 'refresh', 'discardDraft', 'navigate:/expense/success', 'reset']);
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

test('the draft is discarded after the refresh, right before navigate', async () => {
  const h = harness(async () => {});
  await runPostSave(h.steps);
  assert.ok(h.log.indexOf('refresh') < h.log.indexOf('discardDraft'));
  assert.equal(h.log.indexOf('discardDraft') + 1, h.log.indexOf('navigate:/expense/success'));
});

test('a hung refresh does not discard the draft before the timeout ends', async () => {
  const h = harness(() => new Promise(() => {}));
  const origWarn = console.warn; console.warn = () => {};
  try { await runPostSave(h.steps); } finally { console.warn = origWarn; }
  assert.ok(h.log.indexOf('refresh') < h.log.indexOf('discardDraft'));
});

test('when navigate throws, the form is reset and the fallback runs', async () => {
  const h = harness(async () => {}, true);
  const origWarn = console.warn; console.warn = () => {};
  try { await runPostSave(h.steps); } finally { console.warn = origWarn; }
  assert.deepEqual(h.log, ['closeSheets', 'refresh', 'discardDraft', 'navigate:/expense/success', 'reset', 'fallback:/']);
});

test('when navigate and the fallback both throw, runPostSave still resolves', async () => {
  const h = harness(async () => {}, true);
  h.steps.fallbackNavigate = () => { throw new Error('replace failed'); };
  const origWarn = console.warn; console.warn = () => {};
  try { await runPostSave(h.steps); } finally { console.warn = origWarn; }
  assert.equal(h.log.at(-1), 'reset');
});
