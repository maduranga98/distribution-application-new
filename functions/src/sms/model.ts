/** SMS log constants and the retry schedule. Pure, so it is unit tested. */

export const SMS_STATUSES = ['queued', 'sent', 'delivered', 'failed'] as const;
export type SmsStatus = (typeof SMS_STATUSES)[number];

export const SMS_KINDS = ['dispatch', 'test', 'credit_reminder'] as const;
export type SmsKind = (typeof SMS_KINDS)[number];

/** LKR 0.58 per part, in cents, when the company has not set smsCostPerPart. */
export const DEFAULT_COST_PER_PART = 58;

/** Waits before retry 1, 2 and 3: 5 minutes, 30 minutes, 2 hours. */
export const RETRY_DELAYS_MS: readonly number[] = [5 * 60_000, 30 * 60_000, 2 * 60 * 60_000];
export const MAX_RETRIES = RETRY_DELAYS_MS.length;
/** The first send plus every retry. */
export const MAX_ATTEMPTS = MAX_RETRIES + 1;

/** How long a worker owns a message it is sending; a crashed worker's lease simply expires. */
export const LEASE_MS = 2 * 60_000;

export type AfterFailure =
  { status: 'queued'; retryAt: Date } | { status: 'failed'; retryAt: null };

/**
 * What happens to a message whose send just failed. `attempts` counts the send
 * that failed. Transient failures are retried with backoff until the retries
 * run out; permanent ones fail at once.
 */
export function afterFailure(attempts: number, retryable: boolean, now: Date): AfterFailure {
  const delay = RETRY_DELAYS_MS[attempts - 1];
  if (!retryable || delay === undefined) return { status: 'failed', retryAt: null };
  return { status: 'queued', retryAt: new Date(now.getTime() + delay) };
}
