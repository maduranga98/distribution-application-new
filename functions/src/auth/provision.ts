import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { adminAuth } from '../admin';
import type { Role } from './roles';

export type NewUser = {
  companyId: string;
  role: Role;
  email: string;
  displayName: string;
  phone: string | null;
  distributorId: string | null;
  vehicleId: string | null;
  createdBy: string;
  /** Areas switched off by an access profile. */
  off?: readonly string[];
};

/** Custom claims for a user: the only source of identity for rules and functions. */
export function claimsFor(user: NewUser): Record<string, string | string[]> {
  const claims: Record<string, string | string[]> = { companyId: user.companyId, role: user.role };
  if (user.distributorId) claims.distributorId = user.distributorId;
  if (user.vehicleId) claims.vehicleId = user.vehicleId;
  if (user.off && user.off.length > 0) claims.off = [...user.off];
  return claims;
}

/** The users/{uid} document written next to the Auth account. */
export function userDocument(uid: string, user: NewUser) {
  return {
    uid,
    email: user.email,
    displayName: user.displayName,
    phone: user.phone,
    role: user.role,
    companyId: user.companyId,
    distributorId: user.distributorId,
    vehicleId: user.vehicleId,
    active: true,
    mustChangePassword: true,
    createdBy: user.createdBy,
    createdAt: FieldValue.serverTimestamp(),
    claimsUpdatedAt: FieldValue.serverTimestamp(),
  };
}

/** Creates the Auth account, mapping a duplicate email to an already-exists error. */
export async function createAuthAccount(
  email: string,
  displayName: string,
  password: string,
): Promise<string> {
  try {
    const record = await adminAuth().createUser({
      email,
      displayName,
      password,
      emailVerified: false,
      disabled: false,
    });
    return record.uid;
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'auth/email-already-exists') {
      throw new HttpsError('already-exists', 'A user with this email already exists.');
    }
    throw error;
  }
}

/** Best-effort removal of an Auth account after a failed provisioning step. */
export async function removeAuthAccount(uid: string): Promise<void> {
  try {
    await adminAuth().deleteUser(uid);
  } catch {
    // The account may already be gone; there is nothing more to roll back.
  }
}
