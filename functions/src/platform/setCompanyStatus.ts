import { FieldValue } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { adminAuth, adminDb } from '../admin';
import { parseInput } from '../auth/schemas';
import { auditData } from './audit';
import { requireActivePlatformAdmin } from './guard';
import { setCompanyStatusSchema, type CompanyStatus } from './schemas';

export type SetCompanyStatusResult = {
  companyId: string;
  status: CompanyStatus;
  /** Auth accounts changed. */
  usersChanged: number;
  /** Accounts that could not be changed; run the same call again to retry them. */
  failed: number;
};

/**
 * Which users to touch. Suspending disables every account. Reactivating
 * re-enables only those that are still active in the company: anyone a manager
 * had switched off before the suspension stays off.
 */
export function usersToChange(
  status: CompanyStatus,
  users: readonly { uid: string; active: boolean }[],
): string[] {
  return users.filter((user) => status === 'suspended' || user.active).map((user) => user.uid);
}

/** Runs `task` over `items`, `size` at a time, and returns the items that failed. */
async function inBatches<T>(
  items: readonly T[],
  size: number,
  task: (item: T) => Promise<void>,
): Promise<T[]> {
  const failed: T[] = [];
  for (let index = 0; index < items.length; index += size) {
    const slice = items.slice(index, index + size);
    const results = await Promise.allSettled(slice.map(task));
    results.forEach((result, position) => {
      if (result.status === 'rejected') {
        failed.push(slice[position] as T);
        logger.error('Could not change a user during a status change', { error: result.reason });
      }
    });
  }
  return failed;
}

/**
 * Platform admins only. Suspends or reactivates a company.
 *
 * The status is written first (companies/{id}.status), because the Firestore
 * rules refuse every read and write of a suspended company's data from that
 * moment. Then every Auth user of the company is disabled and its refresh
 * tokens revoked, so nobody can sign in or keep a session. Reactivation
 * re-enables the accounts. The call is safe to repeat.
 */
export const setCompanyStatus = onCall<unknown, Promise<SetCompanyStatusResult>>(
  { timeoutSeconds: 300 },
  callable('setCompanyStatus', async (request) => {
    const actor = await requireActivePlatformAdmin(request);
    const { companyId, status, reason } = parseInput(setCompanyStatusSchema, request.data);

    const db = adminDb();
    const companyRef = db.doc(`companies/${companyId}`);
    const company = await companyRef.get();
    if (!company.exists) throw new HttpsError('not-found', 'Company not found.');
    const previous: unknown = company.get('status');

    const batch = db.batch();
    batch.update(companyRef, {
      status,
      active: status === 'active',
      statusChangedAt: FieldValue.serverTimestamp(),
      statusChangedBy: actor.uid,
      statusReason: status === 'suspended' ? reason : '',
    });
    batch.set(
      db.doc(`platformCompanies/${companyId}`),
      {
        status,
        statusReason: status === 'suspended' ? reason : '',
        statusChangedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    batch.set(
      db.collection('platformAuditLog').doc(),
      auditData({
        what: status === 'suspended' ? 'company.suspend' : 'company.reactivate',
        companyId,
        actor,
        detail: { from: typeof previous === 'string' ? previous : 'active', to: status, reason },
      }),
    );
    await batch.commit();

    const snapshot = await companyRef.collection('users').get();
    const uids = usersToChange(
      status,
      snapshot.docs.map((doc) => ({ uid: doc.id, active: doc.get('active') !== false })),
    );
    const auth = adminAuth();
    const failed = await inBatches(uids, 10, async (uid) => {
      await auth.updateUser(uid, { disabled: status === 'suspended' });
      if (status === 'suspended') await auth.revokeRefreshTokens(uid);
    });

    return { companyId, status, usersChanged: uids.length - failed.length, failed: failed.length };
  }),
);
