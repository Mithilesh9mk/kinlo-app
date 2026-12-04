/**
 * SMS de-duplication (lib/sms/dedupe.ts). Run with:
 *   npx tsx --test tests/sms-dedupe.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { dedupePayments, isSamePayment } from '../lib/sms/dedupe';
import type { ParsedPayment } from '../lib/sms/types';

const T = Date.UTC(2026, 11, 3, 13, 41);
let n = 0;
const pay = (over: Partial<ParsedPayment> & { t?: number }): ParsedPayment => ({
  sourceRef: `h${++n}`,
  amount: 100,
  payee: null,
  occurredAt: new Date(over.t ?? T).toISOString(),
  bank: 'HDFC Bank',
  kind: 'upi',
  ref: null,
  suggestedCategory: null,
  ...over,
});

test('same hash collapses to one', () => {
  const a = pay({ sourceRef: 'x', ref: '111111111111' });
  const b = pay({ sourceRef: 'x', ref: '111111111111', t: T + 5000 });
  assert.equal(dedupePayments([a, b]).length, 1);
});

test('bank debit plus UPI alert without reference: same bank, same amount, 3 minutes apart', () => {
  const a = pay({ ref: '222222222222' });
  const b = pay({ t: T + 3 * 60_000 }); // no ref on the alert
  assert.equal(dedupePayments([a, b]).length, 1);
});

test('two real payments with different references are kept', () => {
  const a = pay({ ref: '333333333333' });
  const b = pay({ ref: '444444444444', t: T + 60_000 });
  assert.equal(isSamePayment(a, b), false);
  assert.equal(dedupePayments([a, b]).length, 2);
});

test('same amount more than 10 minutes apart is two payments', () => {
  const a = pay({});
  const b = pay({ t: T + 11 * 60_000 });
  assert.equal(dedupePayments([a, b]).length, 2);
});

test('different bank without references is two payments', () => {
  const a = pay({});
  const b = pay({ bank: 'SBI', t: T + 60_000 });
  assert.equal(dedupePayments([a, b]).length, 2);
});

test('different amounts are two payments', () => {
  assert.equal(dedupePayments([pay({}), pay({ amount: 101, t: T + 1000 })]).length, 2);
});

test('keeps the earliest and fills the missing payee', () => {
  const a = pay({ payee: null });
  const b = pay({ payee: 'Swiggy', t: T + 30_000 });
  const out = dedupePayments([b, a]); // order does not matter
  assert.equal(out.length, 1);
  assert.equal(out[0].payee, 'Swiggy');
  assert.equal(out[0].occurredAt, new Date(T).toISOString());
});

test('empty input', () => {
  assert.deepEqual(dedupePayments([]), []);
});
