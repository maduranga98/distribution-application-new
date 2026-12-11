import { HttpsError, onCall } from 'firebase-functions/v2/https';
import type { Firestore } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '../admin';
import { readCaller } from './caller';
import { generateTemporaryPassword } from './password';
import {
  canAdministerUsers,
  canCreateRole,
  resolveTargetScope,
  type Caller,
  type TargetScope,
} from './policy';
import { claimsFor, createAuthAccount, removeAuthAccount, userDocument } from './provision';
import type { CompanyMode, Role } from './roles';
import { createUserSchema, parseInput, type CreateUserInput } from './schemas';

export type CreateUserResult = {
  uid: string;
  email: string;
  role: Role;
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
  }
}

/**
 * Owner, manager, or distributor (own reps only). The company always comes from
 * the caller's claims; distributorId and vehicleId are derived from the caller or
 * validated against the company. Returns the temporary password once.
 */
export const createUser = onCall<unknown, Promise<CreateUserResult>>(async (request) => {
  const caller = readCaller(request);
  if (!canAdministerUsers(caller.role)) {
    throw new HttpsError('permission-denied', 'You cannot create users.');
  }
  const input: CreateUserInput = parseInput(createUserSchema, request.data);
  if (!canCreateRole(caller.role, input.role)) {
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

  const newUser = {
    companyId: caller.companyId,
    role: input.role,
    email: input.email,
    displayName: input.displayName,
    phone: input.phone,
    distributorId: scope.distributorId,
    vehicleId: scope.vehicleId,
    createdBy: caller.uid,
  };

  const temporaryPassword = generateTemporaryPassword();
  const uid = await createAuthAccount(input.email, input.displayName, temporaryPassword);
  try {
    await adminAuth().setCustomUserClaims(uid, claimsFor(newUser));
    await db.doc(`companies/${caller.companyId}/users/${uid}`).set(userDocument(uid, newUser));
  } catch {
    await removeAuthAccount(uid);
    throw new HttpsError('internal', 'Could not create the user.');
  }

  return { uid, email: input.email, role: input.role, temporaryPassword };
});
