import { FieldValue } from 'firebase-admin/firestore';
import type { Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { adminAuth, adminDb } from '../admin';
import { PENDING_UID, assignRepCode, releaseRepCode, reserveRepCode } from '../team/repCodes';
import { repLoginEmail } from '../team/repCode';
import { reserveGeneratedRepCode } from '../team/generateRepCode';
import { applyRepVehicle } from '../team/vehicles';
import { readCaller } from './caller';
import { generateLoginPassword, generateRepPassword } from './password';
import { usernameEmail } from './signInName';
import {
  canAdministerUsers,
  canCreateRole,
  profileAllowsUser,
  resolveTargetScope,
  type Caller,
  type TargetScope,
} from './policy';
import { claimsFor, createAuthAccount, removeAuthAccount, userDocument } from './provision';
import type { CompanyMode, Role } from './roles';
import { createUserSchema, parseInput, type CreateUserInput } from './schemas';

export type CreateUserResult = {
  uid: string;
  /** The Auth login. For a rep this is the synthetic address; show the rep code instead. */
  email: string;
  role: Role;
  /** Set for reps only. */
  repCode: string | null;
  /** Shown once; the user must change it at first sign-in. */
  temporaryPassword: string;
};

/** Loads the company mode and confirms both the company and the caller are active. */
export async function loadCompanyMode(db: Firestore, caller: Caller): Promise<CompanyMode> {
  const [company, callerDoc] = await Promise.all([
    db.doc(`companies/${caller.companyId}`).get(),
    db.doc(`companies/${caller.companyId}/users/${caller.uid}`).get(),
  ]);
  if (!company.exists || company.get('active') === false) {
    throw new HttpsError('failed-precondition', 'This company is not active.');
  }
  if (!callerDoc.exists || callerDoc.get('active') === false) {
    throw new HttpsError('permission-denied', 'Your account is not active.');
  }
  return company.get('mode') === 'direct' ? 'direct' : 'principal';
}

/** Confirms the distributor (and vehicle) belong to the caller's company. */
async function assertScopeInCompany(
  db: Firestore,
  companyId: string,
  role: Role,
  scope: TargetScope,
): Promise<void> {
  if (!scope.distributorId) return;
  const distributor = await db
    .doc(`companies/${companyId}/distributors/${scope.distributorId}`)
    .get();
  if (!distributor.exists || distributor.get('active') === false) {
    throw new HttpsError('invalid-argument', 'Unknown or inactive distributor.');
  }
  if (role === 'rep' && scope.vehicleId) {
    const vehicle = await db.doc(`companies/${companyId}/vehicles/${scope.vehicleId}`).get();
    if (
      !vehicle.exists ||
      vehicle.get('active') === false ||
      vehicle.get('distributorId') !== scope.distributorId
    ) {
      throw new HttpsError('invalid-argument', 'Unknown vehicle for this distributor.');
    }
    const holder: unknown = vehicle.get('repId');
    if (typeof holder === 'string' && holder) {
      throw new HttpsError(
        'failed-precondition',
        'This vehicle is assigned to another rep. Unassign it first.',
      );
    }
  }
}

/**
 * Owner, manager, or distributor (own reps only). The company always comes from
 * the caller's claims; distributorId and vehicleId are derived from the caller or
 * validated against the company. Returns the temporary password once.
 *
 * Reps are created from a rep code: their login email is
 * {repCode}@{companyId}.rep.local, and the code is reserved first so it stays
 * unique in the company. A rep's vehicle is attached afterwards through
 * applyRepVehicle, which also marks the vehicle as theirs.
 */
export const createUser = onCall<unknown, Promise<CreateUserResult>>(
  callable('createUser', async (request) => {
    const caller = readCaller(request);
    if (!canAdministerUsers(caller.role)) {
      throw new HttpsError('permission-denied', 'You cannot create users.');
    }
    const input: CreateUserInput = parseInput(createUserSchema, request.data);
    if (!canCreateRole(caller.role, input.role) || !profileAllowsUser(caller, input.role)) {
      throw new HttpsError('permission-denied', `You cannot create ${input.role} users.`);
    }

    const db = adminDb();
    const mode = await loadCompanyMode(db, caller);
    const scope = resolveTargetScope({
      caller,
      mode,
      role: input.role,
      distributorId: input.distributorId,
      vehicleId: input.vehicleId,
    });
    await assertScopeInCompany(db, caller.companyId, input.role, scope);

    // A rep code left blank is generated; either way it is reserved before the account exists.
    let repCode: string | null = null;
    if (input.role === 'rep') {
      if (input.repCode) {
        repCode = input.repCode;
        await reserveRepCode(db, caller.companyId, repCode, PENDING_UID);
      } else {
        repCode = await reserveGeneratedRepCode(db, caller.companyId, PENDING_UID);
      }
    }
    const loginEmail = repCode
      ? repLoginEmail(caller.companyId, repCode)
      : input.username
        ? usernameEmail(input.username)
        : (input.email ?? '');

    // The vehicle is attached after the account exists, so claims and the vehicle
    // document are written by the one function that keeps them in step.
    const newUser = {
      companyId: caller.companyId,
      role: input.role,
      email: loginEmail,
      displayName: input.displayName,
      phone: input.phone,
      distributorId: scope.distributorId,
      vehicleId: null,
      createdBy: caller.uid,
    };

    const temporaryPassword = repCode ? generateRepPassword() : generateLoginPassword();
    let uid: string;
    try {
      uid = await createAuthAccount(loginEmail, input.displayName, temporaryPassword);
    } catch (error) {
      if (repCode) await releaseRepCode(db, caller.companyId, repCode);
      throw error;
    }

    const userRef = db.doc(`companies/${caller.companyId}/users/${uid}`);
    try {
      await adminAuth().setCustomUserClaims(uid, claimsFor(newUser));
      await userRef.set({
        ...userDocument(uid, newUser),
        ...(repCode ? { repCode, dailyCashLimit: input.dailyCashLimit } : {}),
      });
      if (repCode) await assignRepCode(db, caller.companyId, repCode, uid);
      if (repCode && scope.vehicleId) {
        await applyRepVehicle(db, caller.companyId, uid, scope.vehicleId, caller.uid);
      }
    } catch (error) {
      await removeAuthAccount(uid);
      await userRef.delete().catch(() => undefined);
      if (repCode) await releaseRepCode(db, caller.companyId, repCode).catch(() => undefined);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError('internal', 'Could not create the user.');
    }

    await db
      .collection(`companies/${caller.companyId}/auditLog`)
      .add({
        at: FieldValue.serverTimestamp(),
        what: 'user.create',
        who: { uid: caller.uid, role: caller.role },
        old: {},
        new: { role: input.role, ...(repCode ? { repCode } : {}) },
        userId: uid,
      })
      .catch(() => undefined);

    return { uid, email: loginEmail, role: input.role, repCode, temporaryPassword };
  }),
);
