import { sha256Hex } from './sha256';
import type { ParsedPayment, PaymentKind, RawSms } from './types';

/**
 * Turns one bank or UPI debit SMS into a payment suggestion, on the phone.
 *
 * What it keeps: amount, payee, time, bank, kind, reference number and a
 * one-way hash. What it never keeps: the message text. The body is read here
 * and dropped; nothing returned contains it.
 *
 * What it accepts: only messages from bank or payment sender ids (TRAI header
 * form such as "AX-HDFCBK"; personal numbers are never read) that say money
 * LEFT the account. Everything else returns null: OTPs, credits, refunds,
 * failed or reversed payments, mandates and "will be debited" notices, bill
 * reminders, promotions, foreign-currency card spends.
 *
 * The same filter runs in the native module before anything reaches
 * JavaScript (modules/kinlo-sms). Keep SENDER_RE and the debit words in sync.
 */

/** "AX-HDFCBK", "VM-SBIUPI-S", "JD-ICICIB": 2 letters, dash, 3 to 9 letters or digits, optional -S/-T/-P/-G. */
export const SENDER_RE = /^[A-Z]{2}-[A-Z0-9]{3,9}(?:-[A-Z])?$/;

export function isBankSender(sender: string): boolean {
  return SENDER_RE.test((sender ?? '').trim().toUpperCase());
}

// Sender code (the part after the dash) to a readable bank name.
const BANKS: Array<[RegExp, string]> = [
  [/^HDFC/, 'HDFC Bank'],
  [/^SBI/, 'SBI'],
  [/^ICICI/, 'ICICI Bank'],
  [/^AXIS/, 'Axis Bank'],
  [/^KOTAK/, 'Kotak Bank'],
  [/^PNB/, 'PNB'],
  [/^BOI/, 'Bank of India'],
  [/^BOB/, 'Bank of Baroda'],
  [/^CANBNK|^CNRB/, 'Canara Bank'],
  [/^UNION|^UBI/, 'Union Bank'],
  [/^IDFC/, 'IDFC FIRST Bank'],
  [/^YES/, 'Yes Bank'],
  [/^INDBNK|^INDIAN/, 'Indian Bank'],
  [/^PAYTM|^PYTM/, 'Paytm Payments Bank'],
  [/^AIRBNK|^AIRTEL/, 'Airtel Payments Bank'],
  [/^FEDBNK|^FEDERAL/, 'Federal Bank'],
  [/^IDBI/, 'IDBI Bank'],
  [/^RBL/, 'RBL Bank'],
  [/^AUBANK|^AUSFB/, 'AU Small Finance Bank'],
  [/^INDUS/, 'IndusInd Bank'],
  [/^BANDHAN|^BDNBNK/, 'Bandhan Bank'],
  [/^CENTBK|^CBI/, 'Central Bank'],
  [/^SIB|^SOUTHI/, 'South Indian Bank'],
  [/^JKB/, 'J&K Bank'],
  [/^IPPB|^INDPOST/, 'India Post Payments Bank'],
  [/^CITI/, 'Citibank'],
  [/^SCBANK|^SCB/, 'Standard Chartered'],
  [/^HSBC/, 'HSBC'],
  [/^AMEX|^AMEXIN/, 'American Express'],
  [/^BAJAJ|^BAJFIN/, 'Bajaj Finserv'],
];

function senderCode(sender: string): string {
  const parts = sender.trim().toUpperCase().split('-');
  return parts.length >= 2 ? parts[1] : parts[0];
}

export function bankFromSender(sender: string): string | null {
  const code = senderCode(sender);
  for (const [re, name] of BANKS) if (re.test(code)) return name;
  return null;
}

// Messages that are never a spend, whatever else they say.
const REJECT_RE =
  /\b(otp|one[- ]time password|verification code|will be (?:auto[- ]?)?debited|to be (?:auto[- ]?)?debited|scheduled|upcoming|is due|due on|due date|pay (?:now|by|before)|reminder|collect request|requested (?:money|rs|inr)|has requested|mandate|autopay|auto[- ]pay|refund(?:ed)?|reversed|reversal|failed|declined|unsuccessful|not (?:been )?(?:processed|successful)|cashback|offer|apply now|pre-?approved|loan|thank you for (?:your )?payment|payment (?:of .{0,30})?(?:received|credited)|received (?:towards|for) )\b/i;

// "debit alert" style headers count as a debit too.
const DEBIT_RE =
  /\b(debited|debit alert|debit of|debit for|debit by|spent|paid|sent|withdrawn|withdrawal|purchase|purchased|txn of|trf to|transferred)\b|\bdr\.(?=\s)/i;

const CREDIT_RE = /\b(credited|received|deposited)\b/i;

const FOREIGN_RE = /\b(usd|eur|gbp|aed|sgd|aud|cad|jpy|thb|myr|chf|hkd|cny)\s?[0-9]/i;

const AMOUNT_RE = /(?:rs\.?|inr|₹)[\s:]*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi;

// SBI style: "debited by 80.0" with no currency word.
const BARE_AMOUNT_RE = /(?:debited|debit|spent|paid|sent|withdrawn)\s*(?:by|for|with|of)?\s*:?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\b/i;

// Amounts that are balances or limits, not the payment.
const NOT_PAYMENT_AMOUNT_RE = /(bal|balance|avl|avail|available|limit|outstanding|total due|minimum|min\b)[^0-9]{0,14}$/i;

const MAX_AMOUNT = 10_000_000;

/** First amount that is not a balance or limit. */
function extractAmount(body: string): number | null {
  AMOUNT_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = AMOUNT_RE.exec(body)) !== null) {
    const before = body.slice(Math.max(0, m.index - 24), m.index);
    if (NOT_PAYMENT_AMOUNT_RE.test(before)) continue;
    const value = Number(m[1].replace(/,/g, ''));
    if (Number.isFinite(value) && value > 0 && value <= MAX_AMOUNT) return Math.round(value * 100) / 100;
  }
  const bare = BARE_AMOUNT_RE.exec(body);
  if (bare) {
    const value = Number(bare[1].replace(/,/g, ''));
    if (Number.isFinite(value) && value > 0 && value <= MAX_AMOUNT) return Math.round(value * 100) / 100;
  }
  return null;
}

const REF_RE =
  /(?:\bupi(?:[\s:.\-/]*(?:ref(?:erence)?\.?(?:\s*(?:no|number|id)\.?)?|txn\s*(?:id|no)\.?))?[\s:.\-/]*|\bref(?:erence)?\s*(?:no|number|id)?\.?[\s:.\-]*|\brefno[\s:.\-]*|\brrn[\s:.\-]*|\butr[\s:.\-]*|\btxn\s*(?:id|no)\.?[\s:.\-]*)(\d{9,18})\b/i;

function extractRef(body: string): string | null {
  const m = REF_RE.exec(body);
  return m ? m[1] : null;
}

function detectKind(body: string): PaymentKind {
  if (/\batm\b|cash withdrawal|cash wdl/i.test(body)) return 'atm';
  if (/\bupi\b|\bvpa\b|\b[\w.\-]{2,}@[a-z]{2,}\b/i.test(body)) return 'upi';
  if (/\bcard\b|\bcc\b/i.test(body)) return 'card';
  if (/\b(neft|imps|rtgs)\b|net ?banking/i.test(body)) return 'netbanking';
  return 'other';
}

function tidyPayee(raw: string): string | null {
  let s = raw.replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:vpa|a\/c|acct?)\s+/i, '');
  // A UPI address: keep the name part.
  if (s.includes('@')) s = s.split('@')[0];
  s = s.replace(/[\s.,;:\-()]+$/g, '').replace(/^[\s.,;:\-()]+/g, '');
  if (!s || s.length < 2) return null;
  if (/^(your|a\/c|account|bank|upi|ref|refno)\b/i.test(s)) return null;
  if (s.length > 40) s = s.slice(0, 40).trim();
  // ALL CAPS merchant names read better as Title Case.
  if (s === s.toUpperCase() && /[A-Z]{3,}/.test(s)) {
    s = s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase());
  }
  return s;
}

const STOP = '(?=\\s+(?:ref|refno|upi|on\\s+\\d|on\\s+[0-9]|dated|via|using|from|avl|bal|not\\s+you|if\\s+not|call|\\(|\\.\\s|-\\s)|[.,;]|$)';

function extractPayee(body: string, kind: PaymentKind): string | null {
  if (kind === 'atm') return 'ATM withdrawal';
  const text = body.replace(/\s+/g, ' ');

  const patterns: RegExp[] = [
    /\bvpa\s+([A-Za-z0-9._\-]+@[A-Za-z0-9]+)/i,
    new RegExp(`\\b(?:trf|transfer(?:red)?|sent|paid|payment)\\s+to\\s+(?:vpa\\s+)?([^\\n]+?)${STOP}`, 'i'),
    new RegExp(`\\bat\\s+([^\\n]+?)${STOP}`, 'i'),
    /;\s*([^;]+?)\s+credited/i,
    new RegExp(`\\bto\\s+([A-Za-z][^\\n]+?)${STOP}`, 'i'),
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) {
      const p = tidyPayee(m[1]);
      if (p) return p;
    }
  }
  return null;
}

const CATEGORY_HINTS: Array<[RegExp, string]> = [
  [/swiggy|zomato|dominos|pizza|restaurant|cafe|kitchen|bakery|food|burger|mcdonald|kfc|starbucks|chai|tea|biryani|dhaba|eatery|blinkit|zepto|bigbasket|grocery|mart\b|supermarket/i, 'food'],
  [/uber|ola\b|rapido|irctc|redbus|metro|railway|petrol|fuel|diesel|indianoil|bharat ?petroleum|hp ?pay|fastag|makemytrip|goibibo|airlines|indigo|air ?india|cab|parking/i, 'travel'],
  [/electric|power|water|gas|broadband|airtel|jio|vodafone|vi\b|bsnl|recharge|dth|tata ?play|rent|bill ?desk|billdesk|society|maintenance/i, 'utilities'],
];

export function suggestCategory(payee: string | null, kind: PaymentKind): string | null {
  if (kind === 'atm') return 'Cash';
  if (!payee) return null;
  for (const [re, id] of CATEGORY_HINTS) if (re.test(payee)) return id;
  return null;
}

/**
 * Parse one message. Returns null for anything that is not a bank or UPI
 * debit. Never throws.
 */
export function parsePaymentSms(msg: RawSms): ParsedPayment | null {
  try {
    const sender = (msg.sender ?? '').trim().toUpperCase();
    const body = msg.body ?? '';
    if (!sender || !body || !isBankSender(sender)) return null;
    if (!Number.isFinite(msg.receivedAt)) return null;

    if (REJECT_RE.test(body)) return null;
    if (FOREIGN_RE.test(body)) return null;

    const debit = DEBIT_RE.exec(body);
    if (!debit) return null;
    // "Rs 500 credited to your a/c" says credit first. "debited ... ; SWIGGY credited" says debit first.
    const credit = CREDIT_RE.exec(body);
    if (credit && credit.index < debit.index) return null;

    const amount = extractAmount(body);
    if (amount === null) return null;

    const kind = detectKind(body);
    const payee = extractPayee(body, kind);
    const ref = extractRef(body);
    const bank = bankFromSender(sender);
    const occurredAt = new Date(msg.receivedAt).toISOString();

    const hashInput = ref
      ? `ref|${ref}|${amount.toFixed(2)}`
      : `b|${bank ?? senderCode(sender)}|${amount.toFixed(2)}|${Math.floor(msg.receivedAt / 60_000)}`;

    return {
      sourceRef: sha256Hex(hashInput),
      amount,
      payee,
      occurredAt,
      bank,
      kind,
      ref,
      suggestedCategory: suggestCategory(payee, kind),
    };
  } catch {
    return null;
  }
}

/** Parse many, dropping everything that is not a debit. */
export function parsePaymentSmsList(messages: RawSms[]): ParsedPayment[] {
  const out: ParsedPayment[] = [];
  for (const m of messages) {
    const p = parsePaymentSms(m);
    if (p) out.push(p);
  }
  return out;
}
