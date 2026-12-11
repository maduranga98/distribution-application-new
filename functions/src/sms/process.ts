import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { LEASE_MS, afterFailure } from './model';
import { notifySmsFailed } from './notifyFailure';
import { SmsProviderError, type SmsProvider } from './provider';

/**
 * The worker's core: sends one queued message and records the result.
 *
 * It first claims the message in a transaction (status 'queued', due, and not
 * leased by another worker) so two triggers, a retry sweep and a resend never
 * send it twice at once. After the send it writes the outcome: 'sent', back to
 * 'queued' with the next attempt time, or 'failed' once the retries are used
 * up (which also raises the in-app notification).
 */

export type ProcessOutcome = 'sent' | 'retry' | 'failed' | 'skipped';

type Claim = {
  to: string;
  text: string;
  senderId: string;
  attempts: number;
  parts: number;
  costPerPart: number;
  distributorId: string | null;
  distributorName: string;
  orderId: string | null;
  orderNo: string;
};

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function int(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : 0;
}

function millis(value: unknown): number {
  return value instanceof Timestamp ? value.toMillis() : 0;
}

export async function processSms(
  db: Firestore,
  companyId: string,
  logId: string,
  provider: SmsProvider,
  now: Date = new Date(),
): Promise<ProcessOutcome> {
  const ref = db.doc(`companies/${companyId}/smsLog/${logId}`);

  const claim = await db.runTransaction(async (tx): Promise<Claim | null> => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.get('status') !== 'queued') return null;
    if (millis(snap.get('nextAttemptAt')) > now.getTime()) return null;
    if (millis(snap.get('lockUntil')) > now.getTime()) return null;
    tx.update(ref, { lockUntil: Timestamp.fromMillis(now.getTime() + LEASE_MS) });
    return {
      to: str(snap.get('to')),
      text: str(snap.get('text')),
      senderId: str(snap.get('senderId')),
      attempts: int(snap.get('attempts')),
      parts: int(snap.get('parts')),
      costPerPart: int(snap.get('costPerPart')),
      distributorId: str(snap.get('distributorId')) || null,
      distributorName: str(snap.get('distributorName')),
      orderId: str(snap.get('orderId')) || null,
      orderNo: str(snap.get('orderNo')),
    };
  });
  if (!claim) return 'skipped';

  const attempts = claim.attempts + 1;
  try {
    const sent = await provider.send(claim.to, claim.text, claim.senderId);
    await ref.update({
      status: sent.status,
      attempts,
      provider: provider.name,
      providerMessageId: sent.messageId,
      error: null,
      cost: claim.parts * claim.costPerPart,
      sentAt: FieldValue.serverTimestamp(),
      nextAttemptAt: null,
      lockUntil: null,
    });
    return 'sent';
  } catch (caught) {
    const retryable = caught instanceof SmsProviderError ? caught.retryable : true;
    const message = (caught instanceof Error ? caught.message : 'Unknown error').slice(0, 300);
    const next = afterFailure(attempts, retryable, now);
    await ref.update({
      status: next.status,
      attempts,
      provider: provider.name,
      error: message,
      nextAttemptAt: next.retryAt ? Timestamp.fromDate(next.retryAt) : null,
      lockUntil: null,
    });
    if (next.status === 'failed') {
      logger.warn('SMS failed for good', { companyId, logId, attempts });
      await notifySmsFailed(db, companyId, {
        logId,
        distributorId: claim.distributorId,
        distributorName: claim.distributorName,
        orderId: claim.orderId,
        orderNo: claim.orderNo,
        error: message,
      });
      return 'failed';
    }
    return 'retry';
  }
}
