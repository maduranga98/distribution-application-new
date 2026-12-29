import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { readOff } from './areas';
import type { Caller } from './policy';
import { isRole } from './roles';

/** Reads the caller's identity from verified custom claims, never from the payload. */
export function readCaller(request: CallableRequest<unknown>): Caller {
  const auth = request.auth;
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const { companyId, role, distributorId } = auth.token;
  if (typeof companyId !== 'string' || !companyId || !isRole(role)) {
    throw new HttpsError('permission-denied', 'Your account is not linked to a company.');
  }
  const off = readOff(auth.token.off);
  return {
    ...(off.length > 0 ? { off } : {}),
    uid: auth.uid,
    companyId,
    role,
    distributorId: typeof distributorId === 'string' && distributorId ? distributorId : null,
  };
}

/** Throws unless the caller holds the platformAdmin custom claim. */
export function requirePlatformAdmin(request: CallableRequest<unknown>): string {
  const auth = request.auth;
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  if (auth.token.platformAdmin !== true) {
    throw new HttpsError('permission-denied', 'Platform administrators only.');
  }
  return auth.uid;
}
