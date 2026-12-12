import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { adminAuth, adminDb } from '../admin';
import { generateTemporaryPassword } from '../auth/password';
import { createAuthAccount, removeAuthAccount } from '../auth/provision';
import { parseInput } from '../auth/schemas';
import { auditData } from './audit';
import { requireActivePlatformAdmin } from './guard';
import { createPlatformUserSchema, setPlatformUserActiveSchema } from './schemas';

export type CreatePlatformUserResult = {
  uid: string;
  email: string;
  displayName: string;
  /** Shown once. */
  temporaryPassword: string;
};

/**
 * Platform admins only. Creates another platform admin: an Auth account with a
 * temporary password and the platformAdmin claim, plus a platformUsers entry
 * for the console's list. The email must not already have an account, so an
 * existing company user can never become a platform admin this way.
 */
export const createPlatformUser = onCall<unknown, Promise<CreatePlatformUserResult>>(
  callable('createPlatformUser', async (request) => {
    const actor = await requireActivePlatformAdmin(request);
    const { email, displayName } = parseInput(createPlatformUserSchema, request.data);

    const temporaryPassword = generateTemporaryPassword();
    const uid = await createAuthAccount(email, displayName, temporaryPassword);
    const db = adminDb();
    try {
      await adminAuth().setCustomUserClaims(uid, { platformAdmin: true });
      const batch = db.batch();
      batch.set(db.doc(`platformUsers/${uid}`), {
        uid,
        email,
        displayName,
        active: true,
        createdBy: actor.uid,
        createdAt: FieldValue.serverTimestamp(),
      });
      batch.set(
        db.collection('platformAuditLog').doc(),
        auditData({ what: 'platformUser.create', companyId: null, actor, detail: { email, uid } }),
      );
      await batch.commit();
    } catch (error) {
      await removeAuthAccount(uid);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError('internal', 'Could not create the platform user.');
    }
    return { uid, email, displayName, temporaryPassword };
  }),
);

export type SetPlatformUserActiveResult = { uid: string; active: boolean };

/**
 * Platform admins only. Disables or re-enables another platform admin. You
 * cannot disable yourself, and the last active platform admin cannot be
 * disabled. Disabling also removes the claim and revokes sessions, so access
 * ends at once rather than when the ID token next refreshes.
 */
export const setPlatformUserActive = onCall<unknown, Promise<SetPlatformUserActiveResult>>(
  callable('setPlatformUserActive', async (request) => {
    const actor = await requireActivePlatformAdmin(request);
    const { uid, active } = parseInput(setPlatformUserActiveSchema, request.data);
    if (uid === actor.uid) {
      throw new HttpsError('failed-precondition', 'You cannot change your own account.');
    }

    const db = adminDb();
    const ref = db.doc(`platformUsers/${uid}`);
    await db.runTransaction(async (tx) => {
      const target = await tx.get(ref);
      if (!target.exists) throw new HttpsError('not-found', 'Platform user not found.');
      if (!active && target.get('active') !== false) {
        const others = await tx.get(db.collection('platformUsers').where('active', '==', true));
        if (others.docs.every((doc) => doc.id === uid)) {
          throw new HttpsError(
            'failed-precondition',
            'The last active platform admin cannot be disabled.',
          );
        }
      }
      tx.update(ref, { active, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid });
    });

    const auth = adminAuth();
    await auth.updateUser(uid, { disabled: !active });
    if (active) {
      await auth.setCustomUserClaims(uid, { platformAdmin: true });
    } else {
      await auth.setCustomUserClaims(uid, null);
      await auth.revokeRefreshTokens(uid);
    }
    await db.collection('platformAuditLog').add(
      auditData({
        what: active ? 'platformUser.enable' : 'platformUser.disable',
        companyId: null,
        actor,
        detail: { uid },
      }),
    );
    return { uid, active };
  }),
);
