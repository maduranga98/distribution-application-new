import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { adminAuth, adminDb } from '../admin';
import { readCaller } from '../auth/caller';
import { loadCompanyMode } from '../auth/createUser';
import { generateRepPassword, generateTemporaryPassword } from '../auth/password';
import { canAdministerUsers, canEditUser } from '../auth/policy';
import { isRole } from '../auth/roles';
import { parseInput, resetUserPasswordSchema } from '../auth/schemas';

export type ResetUserPasswordResult = {
  uid: string;
  /** Shown once; the user must change it at next sign-in. */
  temporaryPassword: string;
};

/**
 * Sets a new random temporary password for a user in the caller's company and
 * returns it once. Existing sessions are revoked and the user must choose a new
 * password at next sign-in. Nobody resets their own password here or an owner's.
 */
export const resetUserPassword = onCall<unknown, Promise<ResetUserPasswordResult>>(
  callable('resetUserPassword', async (request) => {
    const caller = readCaller(request);
    if (!canAdministerUsers(caller.role)) {
      throw new HttpsError('permission-denied', 'You cannot reset passwords.');
    }
    const { uid } = parseInput(resetUserPasswordSchema, request.data);

    const db = adminDb();
    await loadCompanyMode(db, caller);

    const ref = db.doc(`companies/${caller.companyId}/users/${uid}`);
    const snapshot = await ref.get();
    const role: unknown = snapshot.get('role');
    if (!snapshot.exists || !isRole(role)) throw new HttpsError('not-found', 'User not found.');
    const distributorId: unknown = snapshot.get('distributorId');
    const allowed = canEditUser(caller, {
      uid,
      role,
      distributorId: typeof distributorId === 'string' ? distributorId : null,
    });
    if (!allowed) throw new HttpsError('permission-denied', 'You cannot change this user.');

    const temporaryPassword = role === 'rep' ? generateRepPassword() : generateTemporaryPassword();
    const auth = adminAuth();
    await auth.updateUser(uid, { password: temporaryPassword });
    await auth.revokeRefreshTokens(uid);
    await ref.update({
      mustChangePassword: true,
      passwordResetAt: FieldValue.serverTimestamp(),
      passwordResetBy: caller.uid,
    });
    await db
      .collection(`companies/${caller.companyId}/auditLog`)
      .add({
        at: FieldValue.serverTimestamp(),
        what: 'user.resetPassword',
        who: { uid: caller.uid, role: caller.role },
        old: {},
        new: {},
        userId: uid,
      })
      .catch(() => undefined);

    return { uid, temporaryPassword };
  }),
);
