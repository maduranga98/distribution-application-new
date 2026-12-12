import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';

/**
 * The in-app notification for a message that has failed for good. One document
 * per message (a retried function cannot make a second), for the company
 * audience, in the same collection as the order notifications. Never throws:
 * a notification must not undo a log entry.
 */

export type SmsFailureFacts = {
  logId: string;
  distributorId: string | null;
  distributorName: string;
  orderId: string | null;
  orderNo: string;
  error: string;
};

const ALREADY_EXISTS = 6;

export async function notifySmsFailed(
  db: Firestore,
  companyId: string,
  facts: SmsFailureFacts,
): Promise<void> {
  try {
    await db.doc(`companies/${companyId}/notifications/sms_${facts.logId}_failed`).create({
      kind: 'sms',
      audience: 'company',
      distributorId: facts.distributorId ?? '',
      distributorName: facts.distributorName,
      orderId: facts.orderId ?? '',
      orderNo: facts.orderNo,
      smsLogId: facts.logId,
      error: facts.error.slice(0, 300),
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code: unknown }).code
        : null;
    if (code !== ALREADY_EXISTS) {
      logger.error('SMS failure notification failed', { companyId, logId: facts.logId, error });
    }
  }
}
