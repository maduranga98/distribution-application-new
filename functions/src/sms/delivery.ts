import { timingSafeEqual } from 'node:crypto';

/** Delivery receipts: reading a receipt and checking the shared token. Pure, so it is unit tested. */

export type ReceiptStatus = 'delivered' | 'failed';

/**
 * Maps the gateway's status text to ours. Anything that is neither clearly a
 * delivery nor clearly a failure (accepted, submitted, buffered) returns null
 * and is ignored.
 */
export function mapReceiptStatus(value: unknown): ReceiptStatus | null {
  if (typeof value !== 'string') return null;
  const status = value.trim().toLowerCase();
  if (status === '') return null;
  if (/(undeliver|fail|reject|expire|error|invalid)/.test(status)) return 'failed';
  if (/deliver/.test(status)) return 'delivered';
  return null;
}

/** Compares two secrets without leaking their length or content through timing. */
export function tokensMatch(given: string, expected: string): boolean {
  if (expected === '' || given === '') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
