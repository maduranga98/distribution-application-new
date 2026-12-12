import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { adminAuth, adminDb } from '../admin';
import { readCaller } from './caller';
import { loadCompanyMode } from './createUser';
import { canAdministerUsers, canSetActive } from './policy';
import { isRole } from './roles';
import { parseInput, setUserActiveSchema } from './schemas';

export type SetUserActiveResult = { uid: string; active: boolean };

/**
 * Disables or enables an Auth user and mirrors it on users/{uid}. The target is
 * looked up inside the caller's company, so users of other companies are not found.
 * Disabling also revokes refresh tokens so the session ends at the next refresh.
 */
export const setUserActive = onCall<unknown, Promise<SetUserActiveResult>>(
  callable('setUserActive', async (request) => {
    const caller = readCaller(request);
    if (!canAdministerUsers(caller.role)) {
      throw new HttpsError('permission-denied', 'You cannot change users.');
    }
    const { uid, active } = parseInput(setUserActiveSchema, request.data);

    const db = adminDb();
    await loadCompanyMode(db, caller);

    const ref = db.doc(`companies/${caller.companyId}/users/${uid}`);
    const snapshot = await ref.get();
    const role: unknown = snapshot.get('role');
    if (!snapshot.exists || !isRole(role)) {
      throw new HttpsError('not-found', 'User not found.');
    }
    const distributorId: unknown = snapshot.get('distributorId');
    const allowed = canSetActive(caller, {
      uid,
      role,
      distributorId: typeof distributorId === 'string' ? distributorId : null,
    });
    if (!allowed) {
      throw new HttpsError('permission-denied', 'You cannot change this user.');
    }

    const auth = adminAuth();
    await auth.updateUser(uid, { disabled: !active });
    if (!active) await auth.revokeRefreshTokens(uid);
    await ref.update({ active, updatedAt: FieldValue.serverTimestamp(), updatedBy: caller.uid });

    return { uid, active };
  }),
);
