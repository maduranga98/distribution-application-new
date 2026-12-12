import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { DEFAULT_COST_PER_PART, type SmsKind, type SmsStatus } from './model';
import { notifySmsFailed } from './notifyFailure';
import { normalizeLkMobile } from './phone';
import { smsCost, smsStats } from './template';

/**
 * Puts a message in the company's SMS log with status 'queued'. The log is the
 * queue: companies/{companyId}/smsLog/{id}. The id is the idempotency key (for
 * a dispatch it is built from the order id), and the write is a create, so
 * asking twice for the same message queues it once and never sends it twice.
 */

export type EnqueueInput = {
  /** The idempotency key, used as the document id. */
  id: string;
  /** Whatever number is on record; it is normalised here. */
  to: string;
  /** The rendered message. */
  text: string;
  /** The template it came from (the text itself for a test message). */
  template: string;
  kind: SmsKind;
  distributorId: string | null;
  distributorName: string;
  orderId: string | null;
  orderNo: string;
};

export type EnqueueResult = {
  logId: string;
  /** False when the message already existed; nothing was written. */
  created: boolean;
  status: SmsStatus;
  /** The number could not be normalised; the message was logged as failed and will not be sent. */
  invalidNumber: boolean;
};

const ALREADY_EXISTS = 6;

function isAlreadyExists(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === ALREADY_EXISTS
  );
}

function costPerPartOf(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : DEFAULT_COST_PER_PART;
}

export async function enqueueSms(
  db: Firestore,
  companyId: string,
  input: EnqueueInput,
): Promise<EnqueueResult> {
  const company = await db.doc(`companies/${companyId}`).get();
  const senderId = String(company.get('settings.smsSenderId') ?? '').trim();
  const costPerPart = costPerPartOf(company.get('settings.smsCostPerPart'));

  const normalized = normalizeLkMobile(input.to);
  const stats = smsStats(input.text);
  const invalidNumber = normalized === null;
  const status: SmsStatus = invalidNumber ? 'failed' : 'queued';
  const error = invalidNumber
    ? input.to.trim() === ''
      ? 'The distributor has no SMS number.'
      : `"${input.to.trim()}" is not a valid Sri Lankan mobile number.`
    : null;

  const ref = db.doc(`companies/${companyId}/smsLog/${input.id}`);
  try {
    await ref.create({
      to: normalized ?? input.to.trim(),
      kind: input.kind,
      distributorId: input.distributorId,
      distributorName: input.distributorName,
      orderId: input.orderId,
      orderNo: input.orderNo,
      template: input.template,
      text: input.text,
      chars: stats.chars,
      encoding: stats.encoding,
      parts: stats.parts,
      senderId,
      provider: null,
      providerMessageId: null,
      status,
      attempts: 0,
      resends: 0,
      error,
      // The cost is an estimate until the message is sent; failures cost nothing.
      cost: 0,
      costPerPart,
      estimatedCost: smsCost(stats.parts, costPerPart),
      nextAttemptAt: invalidNumber ? null : Timestamp.now(),
      lockUntil: null,
      createdAt: FieldValue.serverTimestamp(),
      sentAt: null,
      deliveredAt: null,
    });
  } catch (caught) {
    if (isAlreadyExists(caught)) {
      const existing = await ref.get();
      return {
        logId: input.id,
        created: false,
        status: (existing.get('status') as SmsStatus | undefined) ?? 'queued',
        invalidNumber,
      };
    }
    throw caught;
  }
  if (invalidNumber) {
    logger.warn('SMS not queued: invalid number', { companyId, logId: input.id });
    await notifySmsFailed(db, companyId, {
      logId: input.id,
      distributorId: input.distributorId,
      distributorName: input.distributorName,
      orderId: input.orderId,
      orderNo: input.orderNo,
      error: error ?? '',
    });
  }
  return { logId: input.id, created: true, status, invalidNumber };
}
