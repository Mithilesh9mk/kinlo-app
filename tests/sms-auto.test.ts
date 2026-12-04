/** Auto-add rules (lib/sms/autoCore.ts). Run: npx tsx --test tests/sms-auto.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyAuto, turnAutoOn, turnAutoOff, selectForAuto, recordAutoItem, removeAutoItem, pruneAuto,
} from '../lib/sms/autoCore';
import type { Suggestion } from '../lib/sms/storeCore';

const T0 = Date.UTC(2026, 11, 4, 8, 0);
const sug = (id: string, amount: number, atMs: number): Suggestion => ({
  id, amount, payee: 'Shop', occurredAt: new Date(atMs).toISOString(), bank: 'HDFC', kind: 'upi', suggestedCategory: null, state: 'waiting',
});

test('off by default: nothing is auto-added', () => {
  assert.equal(emptyAuto().on, false);
  assert.deepEqual(selectForAuto(emptyAuto(), [sug('a', 100, T0)], []), []);
});

test('only payments after it was turned on; the backlog stays for review', () => {
  const st = turnAutoOn(emptyAuto(), T0);
  const picked = selectForAuto(st, [sug('old', 50, T0 - 3600_000), sug('new', 60, T0 + 3600_000)], []);
  assert.deepEqual(picked.map((s) => s.id), ['new']);
});

test('a payment that looks already added is left for the user', () => {
  const st = turnAutoOn(emptyAuto(), T0);
  const rec = { id: 'r', amount: 60, at: new Date(T0 + 3600_000).toISOString(), label: 'Dinner', kind: 'personal' as const };
  assert.deepEqual(selectForAuto(st, [sug('new', 60, T0 + 3600_000)], [rec]), []);
});

test('turning off stops auto-adding but keeps items', () => {
  let st = turnAutoOn(emptyAuto(), T0);
  st = recordAutoItem(st, { id: 'a', txId: 't', amount: 1, payee: null, occurredAt: '', addedAt: T0 });
  st = turnAutoOff(st);
  assert.equal(st.on, false);
  assert.equal(st.items.length, 1);
  assert.deepEqual(selectForAuto(st, [sug('x', 5, T0 + 1000)], []), []);
});

test('record is idempotent, remove drops one, prune drops old', () => {
  let st = turnAutoOn(emptyAuto(), T0);
  const item = { id: 'a', txId: 't', amount: 1, payee: null, occurredAt: '', addedAt: T0 };
  st = recordAutoItem(recordAutoItem(st, item), item);
  assert.equal(st.items.length, 1);
  assert.equal(pruneAuto(st, T0 + 61 * 86_400_000).items.length, 0);
  assert.equal(removeAutoItem(st, 'a').items.length, 0);
});

test('unseen summary counts only what was added after the user last looked', async () => {
  const { unseenAuto } = await import('../lib/sms/autoCore');
  let st = turnAutoOn(emptyAuto(), T0);
  st = recordAutoItem(st, { id: 'a', txId: 't1', amount: 100, payee: null, occurredAt: '', addedAt: T0 + 10 });
  st = recordAutoItem(st, { id: 'b', txId: 't2', amount: 250, payee: null, occurredAt: '', addedAt: T0 + 20 });
  assert.deepEqual(unseenAuto(st, 0), { count: 2, total: 350 });
  assert.deepEqual(unseenAuto(st, T0 + 15), { count: 1, total: 250 });
  assert.deepEqual(unseenAuto(st, T0 + 30), { count: 0, total: 0 });
});
