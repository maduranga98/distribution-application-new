import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { adminAuth, adminDb } from '../admin';
import { readOff } from '../auth/areas';
import { readCaller } from '../auth/caller';
import { loadCompanyMode } from '../auth/createUser';
import { canAdministerUsers, canChangeRole, canEditUser } from '../auth/policy';
import { claimsFor } from '../auth/provision';
import { isRole, type Role } from '../auth/roles';
import { parseInput, updateUserSchema } from '../auth/schemas';
import { usernameEmail } from '../auth/signInName';
import { repLoginEmail } from './repCode';
import { isRepCodeLocked, releaseRepCode, reserveRepCode } from './repCodes';
import { applyRepVehicle } from './vehicles';

export type UpdateUserResult = { uid: string; role: Role; repCode: string | null };

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * Edits a user in the caller's company. Only the fields sent change.
 *
 * - displayName, phone: any user the caller may manage.
 * - username or email: the sign-in name of anyone but a rep; the old one stops working.
 * - role: owners and managers only, between non-rep roles; the claims are
 *   rewritten and claimsUpdatedAt is stamped so an open session refreshes them.
 * - repCode (reps): immutable once the rep has an invoice or a reserved block;
 *   the rep's login email follows the code.
 * - vehicleId (reps): moves the vehicle assignment (see applyRepVehicle).
 * - dailyCashLimit (reps): integer cents.
 * The distributor never changes here: a rep's records carry it.
 */
export const updateUser = onCall<unknown, Promise<UpdateUserResult>>(
  callable('updateUser', async (request) => {
    const caller = readCaller(request);
    if (!canAdministerUsers(caller.role)) {
      throw new HttpsError('permission-denied', 'You cannot change users.');
    }
    const input = parseInput(updateUserSchema, request.data);
    const { uid } = input;

    const db = adminDb();
    await loadCompanyMode(db, caller);

    const userRef = db.doc(`companies/${caller.companyId}/users/${uid}`);
    const snapshot = await userRef.get();
    const role: unknown = snapshot.get('role');
    if (!snapshot.exists || !isRole(role)) throw new HttpsError('not-found', 'User not found.');
    const distributorId = text(snapshot.get('distributorId')) || null;
    const target = { uid, role, distributorId };
    if (!canEditUser(caller, target)) {
      throw new HttpsError('permission-denied', 'You cannot change this user.');
    }

    const isRep = role === 'rep';
    if (!isRep && (input.repCode !== undefined || input.vehicleId !== undefined)) {
      throw new HttpsError('invalid-argument', 'Only reps have a rep code or a vehicle.');
    }
    if (!isRep && input.dailyCashLimit !== undefined) {
      throw new HttpsError('invalid-argument', 'Only reps have a daily cash limit.');
    }

    const wantedLogin = input.username ? usernameEmail(input.username) : input.email;
    if (isRep && wantedLogin !== undefined) {
      throw new HttpsError('invalid-argument', 'A rep signs in with a rep code.');
    }
    const newLogin =
      wantedLogin !== undefined && wantedLogin !== text(snapshot.get('email')) ? wantedLogin : null;

    const newRole = input.role && input.role !== role ? input.role : null;
    if (newRole && !canChangeRole(caller, target, newRole)) {
      throw new HttpsError('permission-denied', 'You cannot change this user’s role.');
    }
    if (newRole && distributorId === null && newRole === 'distributor') {
      throw new HttpsError('invalid-argument', 'A distributor user needs a distributor.');
    }

    const currentCode = text(snapshot.get('repCode'));
    const newCode = isRep && input.repCode && input.repCode !== currentCode ? input.repCode : null;
    if (newCode && (await isRepCodeLocked(db, caller.companyId, uid))) {
      throw new HttpsError(
        'failed-precondition',
        'The rep code cannot change once the rep has invoices or reserved invoice numbers.',
      );
    }

    const auth = adminAuth();
    if (newCode) await reserveRepCode(db, caller.companyId, newCode, uid);

    try {
      const authChanges: { displayName?: string; email?: string } = {};
      if (input.displayName !== undefined) authChanges.displayName = input.displayName;
      if (newCode) authChanges.email = repLoginEmail(caller.companyId, newCode);
      if (newLogin) authChanges.email = newLogin;
      if (Object.keys(authChanges).length > 0) await auth.updateUser(uid, authChanges);
    } catch (error) {
      if (newCode) await releaseRepCode(db, caller.companyId, newCode).catch(() => undefined);
      const code = (error as { code?: string }).code;
      if (code === 'auth/email-already-exists') {
        throw new HttpsError(
          'already-exists',
          isRep ? 'This rep code is already in use.' : 'This username or email is already in use.',
        );
      }
      throw new HttpsError('internal', 'Could not update the user.');
    }

    const changes: Record<string, unknown> = {
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: caller.uid,
    };
    if (input.displayName !== undefined) changes.displayName = input.displayName;
    if (input.phone !== undefined) changes.phone = input.phone;
    if (input.dailyCashLimit !== undefined) changes.dailyCashLimit = input.dailyCashLimit;
    if (newLogin) changes.email = newLogin;
    if (newCode) {
      changes.repCode = newCode;
      changes.email = repLoginEmail(caller.companyId, newCode);
    }
    const staffRole = newRole === 'manager' || newRole === 'store';
    if (newRole && !staffRole) {
      changes.accessProfileId = null;
      changes.accessOff = [];
    }
    if (newRole) {
      changes.role = newRole;
      changes.claimsUpdatedAt = FieldValue.serverTimestamp();
    }
    await userRef.update(changes);
    if (newCode && currentCode) {
      await releaseRepCode(db, caller.companyId, currentCode).catch(() => undefined);
    }

    if (newRole) {
      await auth.setCustomUserClaims(
        uid,
        claimsFor({
          companyId: caller.companyId,
          role: newRole,
          email: '',
          displayName: '',
          phone: null,
          distributorId: newRole === 'manager' || newRole === 'store' ? null : distributorId,
          vehicleId: null,
          createdBy: caller.uid,
          off: staffRole ? readOff(snapshot.get('accessOff')) : [],
        }),
      );
      if (newRole === 'manager' || newRole === 'store') {
        await userRef.update({ distributorId: null, vehicleId: null });
      }
    }

    if (isRep && input.vehicleId !== undefined) {
      const current = text(snapshot.get('vehicleId')) || null;
      if (input.vehicleId !== current) {
        await applyRepVehicle(db, caller.companyId, uid, input.vehicleId, caller.uid);
      }
    }

    await db
      .collection(`companies/${caller.companyId}/auditLog`)
      .add({
        at: FieldValue.serverTimestamp(),
        what: 'user.update',
        who: { uid: caller.uid, role: caller.role },
        old: { role, ...(currentCode ? { repCode: currentCode } : {}) },
        new: {
          role: newRole ?? role,
          ...(newCode ? { repCode: newCode } : {}),
          ...(newLogin ? { signInChanged: true } : {}),
        },
        userId: uid,
      })
      .catch(() => undefined);

    return { uid, role: newRole ?? role, repCode: newCode ?? (currentCode || null) };
  }),
);
