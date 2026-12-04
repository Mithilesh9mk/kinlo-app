/**
 * Shapes for SMS-based expense suggestions (opt-in, Android only).
 *
 * PRIVACY: nothing in here holds a message body. A raw message exists only as
 * the argument of parsePaymentSms(); what comes out is amount, payee, time,
 * bank, kind and a one-way hash. The body is never stored, logged or sent.
 */

/** What the native reader hands to JavaScript: only messages that already passed the native filter. */
export interface RawSms {
  /** Sender id, e.g. "AX-HDFCBK". */
  sender: string;
  body: string;
  /** Receive time, ms since epoch. */
  receivedAt: number;
}

export type PaymentKind = 'upi' | 'card' | 'atm' | 'netbanking' | 'other';

export interface ParsedPayment {
  /** One-way SHA-256 hex (64 chars): the suggestion id and personal_transactions.source_ref. */
  sourceRef: string;
  amount: number;
  /** Merchant or person paid, cleaned and shortened. null when the message names nobody. */
  payee: string | null;
  /** ISO time of the message. */
  occurredAt: string;
  /** "HDFC Bank", or null for a sender we do not know. */
  bank: string | null;
  kind: PaymentKind;
  /** Bank or UPI reference number, kept only to build the hash and for de-duplication. */
  ref: string | null;
  /** Starting category for the card ("food", "travel", "Cash"...), null when unsure. */
  suggestedCategory: string | null;
}
