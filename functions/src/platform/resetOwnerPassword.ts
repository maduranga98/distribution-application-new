import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { adminAuth, adminDb } from '../admin';
import { generateTemporaryPassword } from '../auth/password';
import { parseInput } from '../auth/schemas';
import { auditData } from './audit';
import { requireActivePlatformAdmin } from './guard';
import { companyIdSchema } from './schemas';

export type ResetOwnerPasswordResult = {
  ownerUid: string;
  ownerEmail: string;
  /** Shown once. */
  temporaryPassword: string;
};

/**
 * Platform admins only. Gives the company's owner a new temporary password and
 * ends their sessions. The owner is found from the company's own users, never
 * from the request.
 */
export const resetOwnerPassword = onCall<unknown, Promise<ResetOwnerPasswordResult>>(
  callable('resetOwnerPassword', async (request) => {
    const actor = await requireActivePlatformAdmin(request);
    const { companyId } = parseInput(companyIdSchema, request.data);

    const db = adminDb();
    const owners = await db
      .collection(`companies/${companyId}/users`)
      .where('role', '==', 'owner')
      .limit(1)
      .get();
    const ownerDoc = owners.docs[0];
    if (!ownerDoc) throw new HttpsError('not-found', 'This company has no owner.');
    const ownerUid = ownerDoc.id;
    const email: unknown = ownerDoc.get('email');
    const ownerEmail = typeof email === 'string' ? email : '';

    const temporaryPassword = generateTemporaryPassword();
    const auth = adminAuth();
    await auth.updateUser(ownerUid, { password: temporaryPassword });
    await auth.revokeRefreshTokens(ownerUid);
    await ownerDoc.ref.update({
      mustChangePassword: true,
      passwordResetAt: FieldValue.serverTimestamp(),
      passwordResetBy: actor.uid,
    });
    await db.collection('platformAuditLog').add(
      auditData({
        what: 'company.resetOwnerPassword',
        companyId,
        actor,
        detail: { ownerEmail },
      }),
    );
    return { ownerUid, ownerEmail, temporaryPassword };
  }),
);
