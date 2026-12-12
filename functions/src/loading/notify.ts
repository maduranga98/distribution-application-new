import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';

/**
 * The in-app notification of a cancelled loading. It follows the order
 * notifications (functions/src/orders/notify.ts): one document in
 * companies/{companyId}/notifications for the distributor, with a
 * deterministic id so a retried function never makes a second one. The
 * dashboard turns the structured fields into text. It is written after the
 * cancellation has committed and never throws: a failed notification must not
 * undo a loading that has been cancelled.
 */

export type LoadingFacts = {
  id: string;
  loadingNo: string;
  distributorId: string;
  vehicleId: string;
  reason: string;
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

/** Tells the distributor its loading was cancelled. Returns whether a notification was created. */
export async function notifyLoadingCancelled(
  db: Firestore,
  companyId: string,
  loading: LoadingFacts,
): Promise<boolean> {
  try {
    await db.doc(`companies/${companyId}/notifications/${loading.id}_cancelled_distributor`).create({
      kind: 'loading',
      audience: 'distributor',
      distributorId: loading.distributorId,
      loadingId: loading.id,
      loadingNo: loading.loadingNo,
      vehicleId: loading.vehicleId,
      status: 'cancelled',
      reason: loading.reason,
      createdAt: FieldValue.serverTimestamp(),
    });
    return true;
  } catch (error) {
    if (!isAlreadyExists(error)) {
      logger.error('Loading notification failed', { companyId, loadingId: loading.id, error });
    }
    return false;
  }
}
