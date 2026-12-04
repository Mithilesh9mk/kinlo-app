/**
 * SMS payment parser (lib/sms/parse.ts). Synthetic messages only, written in
 * the shapes Indian banks and UPI apps use. Run with:
 *   npx tsx --test tests/sms-parse.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePaymentSms, isBankSender, bankFromSender } from '../lib/sms/parse';
import { sha256Hex } from '../lib/sms/sha256';
import type { RawSms } from '../lib/sms/types';

const T = Date.UTC(2026, 11, 3, 13, 41); // 3 Dec 2026, 7:11 PM IST
const sms = (sender: string, body: string, receivedAt = T): RawSms => ({ sender, body, receivedAt });

// -- debits that must parse ----------------------------------------------------

const GOOD: Array<{ name: string; msg: RawSms; amount: number; payee: string | null; kind: string; bank: string | null; ref: string | null }> = [
  {
    name: 'HDFC UPI',
    msg: sms('AX-HDFCBK', 'Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY On 03/12/26 Ref 633712345678 Not You? Call 18002586161'),
    amount: 250, payee: 'Swiggy', kind: 'other', bank: 'HDFC Bank', ref: '633712345678',
  },
  {
    name: 'HDFC UPI VPA',
    msg: sms('VM-HDFCBK-S', 'Rs.1,200.00 debited from a/c **1234 on 03-12-26 to VPA zomato@icici(UPI Ref No 633712349999). Not you? Call 1800'),
    amount: 1200, payee: 'zomato', kind: 'upi', bank: 'HDFC Bank', ref: '633712349999',
  },
  {
    name: 'SBI UPI',
    msg: sms('VM-SBIUPI-S', 'Dear UPI user A/C X1234 debited by 80.0 on date 03Dec26 trf to RAMESH TEA STALL Refno 633712340001. If not u? call 1800111109 for other services-18001234'),
    amount: 80, payee: 'Ramesh Tea Stall', kind: 'upi', bank: 'SBI', ref: '633712340001',
  },
  {
    name: 'ICICI UPI',
    msg: sms('JD-ICICIB-S', 'ICICI Bank Acct XX123 debited for Rs 500.00 on 03-Dec-26; BIG BAZAAR credited. UPI:633712340002. Call 18002662 for dispute.'),
    amount: 500, payee: 'Big Bazaar', kind: 'upi', bank: 'ICICI Bank', ref: '633712340002',
  },
  {
    name: 'Axis debit card',
    msg: sms('AD-AXISBK', 'Spent INR 1,845.50 Axis Bank Card no. XX4321 at AMAZON PAY on 03-12-26 Avl Limit: INR 54,000.00. Not you? SMS BLOCK 4321 to 5676782'),
    amount: 1845.5, payee: 'Amazon Pay', kind: 'card', bank: 'Axis Bank', ref: null,
  },
  {
    name: 'Kotak card',
    msg: sms('BZ-KOTAKB', 'Sent Rs.349.00 from Kotak Bank AC X1111 to uber@axl on 03-12-26.UPI Ref 633712340003. Not you, Call 18602662666'),
    amount: 349, payee: 'uber', kind: 'upi', bank: 'Kotak Bank', ref: '633712340003',
  },
  {
    name: 'PNB UPI',
    msg: sms('AX-PNBSMS', 'A/c 1234 debited INR 150.00 Dec 3 2026 7:11PM. Info: UPI/633712340004/Paid to Chai Point. Avl Bal INR 5,250.00'),
    amount: 150, payee: null, kind: 'upi', bank: 'PNB', ref: '633712340004',
  },
  {
    name: 'Paytm Payments Bank',
    msg: sms('JM-PAYTMB', 'Paid Rs.60 to MILK BASKET from Paytm Payments Bank a/c. UPI Ref No. 633712340005. Bal Rs.1,200'),
    amount: 60, payee: 'Milk Basket', kind: 'upi', bank: 'Paytm Payments Bank', ref: '633712340005',
  },
  {
    name: 'Canara net banking',
    msg: sms('VK-CANBNK', 'An amount of INR 2,000.00 has been DEBITED to your account XX9876 on 03/12/2026 towards IMPS transfer to Amit Kumar. Ref 633712340006'),
    amount: 2000, payee: 'Amit Kumar', kind: 'netbanking', bank: 'Canara Bank', ref: '633712340006',
  },
  {
    name: 'ATM withdrawal',
    msg: sms('AX-HDFCBK', 'Rs 5000.00 withdrawn from HDFC Bank ATM *1234 on 03-12-2026 19:11. Avl Bal Rs 20,000.00'),
    amount: 5000, payee: 'ATM withdrawal', kind: 'atm', bank: 'HDFC Bank', ref: null,
  },
  {
    name: 'Union Bank UPI',
    msg: sms('VM-UNIONB', 'A/c *1234 Debited for Rs:99.00 on 03-12-2026 17:20:11 by UPI Ref No 633712340007; Credited to JIO PREPAID'),
    amount: 99, payee: 'Jio Prepaid', kind: 'upi', bank: 'Union Bank', ref: '633712340007',
  },
  {
    name: 'IDFC FIRST',
    msg: sms('AD-IDFCFB', 'Your A/C XX1234 is debited by INR 275.00 on 03-DEC-26 and credited to Zepto Marketplace. UPI Ref 633712340008. Avl bal INR 9,999.00'),
    amount: 275, payee: null, kind: 'upi', bank: 'IDFC FIRST Bank', ref: '633712340008',
  },
  {
    name: 'Yes Bank card',
    msg: sms('QP-YESBNK', 'Rs 3,499 spent on YES BANK Credit Card XX5566 at MAKEMYTRIP on 03-12-26. Avl Cr Limit Rs 70,000'),
    amount: 3499, payee: 'Makemytrip', kind: 'card', bank: 'Yes Bank', ref: null,
  },
  {
    name: 'Bank of Baroda UPI',
    msg: sms('VM-BOBSMS', 'Rs.40.00 Dr. from A/C XXXXXX1234 and Cr. to dhaba@ybl. Ref:633712340009. AvlBal:Rs1000'),
    amount: 40, payee: null, kind: 'upi', bank: 'Bank of Baroda', ref: '633712340009',
  },
  {
    name: 'Debit alert header',
    msg: sms('AX-FEDBNK', 'Debit Alert: Rs. 720.00 debited from your Federal Bank a/c XX1234 on 03/12/26 for UPI payment to Reliance Fresh. Ref 633712340010'),
    amount: 720, payee: 'Reliance Fresh', kind: 'upi', bank: 'Federal Bank', ref: '633712340010',
  },
  {
    name: 'Unknown bank sender',
    msg: sms('AX-MYCOOP', 'Rs 300 debited from your a/c on 03-12-26 for UPI txn to Local Mart. UPI Ref 633712340011'),
    amount: 300, payee: 'Local Mart', kind: 'upi', bank: null, ref: '633712340011',
  },
];

for (const g of GOOD) {
  test(`parses: ${g.name}`, () => {
    const p = parsePaymentSms(g.msg);
    assert.ok(p, 'should parse');
    assert.equal(p!.amount, g.amount);
    assert.equal(p!.kind, g.kind);
    assert.equal(p!.bank, g.bank);
    assert.equal(p!.ref, g.ref);
    if (g.payee !== null) assert.equal(p!.payee, g.payee);
    assert.match(p!.sourceRef, /^[0-9a-f]{64}$/);
    assert.equal(p!.occurredAt, new Date(T).toISOString());
  });
}

// -- messages that must NOT parse ---------------------------------------------

const BAD: Array<[string, RawSms]> = [
  ['OTP', sms('AX-HDFCBK', 'Your OTP for transaction of Rs.500.00 at SWIGGY is 482913. Do not share. Valid for 10 mins.')],
  ['credit', sms('AX-HDFCBK', 'Rs.5,000.00 credited to a/c **1234 on 03-12-26 by VPA friend@ybl (UPI Ref 633712340012)')],
  ['credit received', sms('VM-SBIUPI-S', 'Dear Customer, Rs 750 received from AMIT KUMAR in your A/C X1234 on 03Dec26. Refno 633712340013')],
  ['refund', sms('AX-HDFCBK', 'Refund of Rs.1,299.00 for your order has been credited to your card XX4321.')],
  ['failed debit', sms('AX-AXISBK', 'Your transaction of Rs 500 at AMAZON failed. Amount debited will be reversed in 3-5 days.')],
  ['reversed', sms('AX-ICICIB', 'Rs 500.00 debited on 03-Dec-26 has been reversed to your account. UPI:633712340014')],
  ['declined', sms('AX-AXISBK', 'Your card txn of INR 900 at ZOMATO was declined due to insufficient funds.')],
  ['mandate', sms('AX-HDFCBK', 'Rs.649.00 will be debited from your a/c on 05-12-26 towards NETFLIX as per e-mandate. Ref 633712340015')],
  ['autopay set', sms('VM-ICICIB', 'Autopay mandate registered. Rs 199 will be auto-debited every month for Spotify.')],
  ['bill reminder', sms('AX-HDFCBK', 'Your credit card bill of Rs 12,450.00 is due on 10-12-26. Pay now to avoid late fee.')],
  ['collect request', sms('VM-PAYTMB', 'SHOP has requested Rs 250 from you on UPI. Approve in your UPI app. Do not share PIN.')],
  ['promo', sms('AX-HDFCBK', 'Get a pre-approved personal loan up to Rs 10,00,000. Apply now at hdfcbk.com/loan')],
  ['promo cashback', sms('JD-ICICIB', 'Spend Rs 5,000 on your ICICI card this month and get cashback offer of Rs 500.')],
  ['foreign card', sms('AX-AXISBK', 'Spent USD 20.00 on Axis Bank Card XX4321 at NETFLIX.COM on 03-12-26 (Rs 1,650). Avl limit Rs 50,000')],
  ['personal number', sms('+919876543210', 'Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY On 03/12/26 Ref 633712345678')],
  ['plain chat', sms('Mom', 'I paid the electricity bill, will give you Rs 500 later')],
  ['no amount', sms('AX-HDFCBK', 'Your account has been debited for UPI txn. Check passbook.')],
  ['balance only', sms('AX-HDFCBK', 'Your Avl Bal is Rs 20,000.00 as on 03-12-26. Debited txns can be seen in app.')],
  ['empty', sms('AX-HDFCBK', '')],
  ['card payment received', sms('AX-HDFCBK', 'Payment of Rs 12,000.00 received towards your HDFC Bank Credit Card XX4321 on 03-12-26. Thank you.')],
  ['absurd amount', sms('AX-HDFCBK', 'Sent Rs.99,999,999,999.00 From HDFC Bank A/C *1234 To X On 03/12/26 Ref 633712345678')],
];

for (const [name, msg] of BAD) {
  test(`ignores: ${name}`, () => {
    assert.equal(parsePaymentSms(msg), null);
  });
}

// -- details --------------------------------------------------------------------

test('amount skips the balance and limit', () => {
  const p = parsePaymentSms(sms('AX-AXISBK', 'Avl Limit INR 54,000.00. Spent INR 845.50 Axis Bank Card no. XX4321 at CAFE COFFEE DAY on 03-12-26'))!;
  assert.equal(p.amount, 845.5);
});

test('same reference and amount from two senders give the same hash', () => {
  const a = parsePaymentSms(sms('AX-HDFCBK', 'Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY On 03/12/26 Ref 633712345678'))!;
  const b = parsePaymentSms(sms('JM-PAYTMB', 'Paid Rs.250 to SWIGGY from Paytm Payments Bank a/c. UPI Ref No. 633712345678'))!;
  assert.equal(a.sourceRef, b.sourceRef);
});

test('different amounts with the same reference differ', () => {
  const a = parsePaymentSms(sms('AX-HDFCBK', 'Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY On 03/12/26 Ref 633712345678'))!;
  const b = parsePaymentSms(sms('AX-HDFCBK', 'Sent Rs.251.00 From HDFC Bank A/C *1234 To SWIGGY On 03/12/26 Ref 633712345678'))!;
  assert.notEqual(a.sourceRef, b.sourceRef);
});

test('without a reference the hash uses bank, amount and the minute', () => {
  const m = (t: number) => parsePaymentSms(sms('AX-AXISBK', 'Spent INR 100.00 Axis Bank Card no. XX4321 at SHOP on 03-12-26', t))!;
  assert.equal(m(T).sourceRef, m(T + 20_000).sourceRef);
  assert.notEqual(m(T).sourceRef, m(T + 120_000).sourceRef);
});

test('result never contains the message text', () => {
  const p = parsePaymentSms(sms('AX-HDFCBK', 'Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY On 03/12/26 Ref 633712345678 Not You? Call 18002586161'))!;
  const dump = JSON.stringify(p);
  assert.ok(!dump.includes('Not You'));
  assert.ok(!dump.includes('18002586161'));
  assert.ok(!dump.includes('1234 To'));
});

test('category hints', () => {
  assert.equal(parsePaymentSms(sms('AX-HDFCBK', 'Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY On 03/12/26 Ref 633712345678'))!.suggestedCategory, 'food');
  assert.equal(parsePaymentSms(sms('AX-HDFCBK', 'Rs 5000.00 withdrawn from HDFC Bank ATM *1234 on 03-12-2026 19:11'))!.suggestedCategory, 'Cash');
  assert.equal(parsePaymentSms(sms('AX-AXISBK', 'Spent INR 100.00 Axis Bank Card no. XX4321 at SOME SHOP on 03-12-26'))!.suggestedCategory, null);
});

test('sender header shapes', () => {
  for (const ok of ['AX-HDFCBK', 'VM-SBIUPI-S', 'jd-icicib', 'BZ-KOTAKB-T']) assert.equal(isBankSender(ok), true, ok);
  for (const no of ['+919876543210', '9876543210', 'HDFCBK', 'Mom', 'AX-', 'A-HDFCBK', '']) assert.equal(isBankSender(no), false, no);
  assert.equal(bankFromSender('AX-SBIINB'), 'SBI');
  assert.equal(bankFromSender('AX-ZZZZZZ'), null);
});

test('sha256 known vectors', () => {
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(
    sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
  );
  // multi-byte input does not throw and is stable
  assert.equal(sha256Hex('₹'), sha256Hex('₹'));
  assert.match(sha256Hex('₹'), /^[0-9a-f]{64}$/);
});
