/**
 * Shared Sprout fetch — lib/sprout/fetchGate.ts
 *
 * Run with: npx tsx --test tests/sprout-fetch-gate.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFetchGate } from '../lib/sprout/fetchGate';

function setup(ttl = 1000) {
  let clock = 0;
  let calls = 0;
  const pending: ((v: number) => void)[] = [];
  const gate = createFetchGate<number>(
    () => {
      calls += 1;
      return new Promise<number>((resolve) => pending.push(resolve));
    },
    ttl,
    () => clock,
  );
  return {
    gate,
    calls: () => calls,
    resolveNext: (v: number) => pending.shift()!(v),
    tick: (ms: number) => { clock += ms; },
  };
}

test('callers at the same moment share one request (Home mount + focus)', async () => {
  const t = setup();
  const a = t.gate.get('u1');
  const b = t.gate.get('u1');
  assert.equal(t.calls(), 1);
  t.resolveNext(5);
  assert.deepEqual(await Promise.all([a, b]), [5, 5]);
});

test('a result inside the TTL is reused, after it a new request runs', async () => {
  const t = setup(1000);
  const a = t.gate.get('u1');
  t.resolveNext(1);
  await a;
  t.tick(999);
  assert.equal(await t.gate.get('u1'), 1);
  assert.equal(t.calls(), 1);
  t.tick(1);
  const c = t.gate.get('u1');
  assert.equal(t.calls(), 2);
  t.resolveNext(2);
  assert.equal(await c, 2);
});

test('force skips the cache and does not join an older running request', async () => {
  const t = setup();
  const old = t.gate.get('u1');
  const forced = t.gate.get('u1', { force: true });
  assert.equal(t.calls(), 2);
  t.resolveNext(1); // the older request
  t.resolveNext(2); // the forced one
  assert.equal(await old, 1);
  assert.equal(await forced, 2);
  // Only the latest request stores its result.
  assert.equal(await t.gate.get('u1'), 2);
  assert.equal(t.calls(), 2);
});

test('keys are separate (account switch on one phone)', async () => {
  const t = setup();
  void t.gate.get('u1');
  void t.gate.get('u2');
  assert.equal(t.calls(), 2);
});

test('a failed request is not cached', async () => {
  let n = 0;
  const gate = createFetchGate<number>(async () => {
    n += 1;
    if (n === 1) throw new Error('offline');
    return 7;
  }, 1000);
  await assert.rejects(gate.get('u1'));
  assert.equal(await gate.get('u1'), 7);
});
