import type { CallableRequest } from 'firebase-functions/v2/https';
import { HttpsError } from 'firebase-functions/v2/https';
import { adminDb } from '../admin';
import { requirePlatformAdmin } from '../auth/caller';

export type PlatformActor = { uid: string; email: string };

/**
 * Throws unless the caller holds the platformAdmin claim and has not been
 * disabled in platformUsers. The claim alone can outlive a disabled account
 * for up to an hour (until the ID token refreshes), so the document is checked
 * as well. A platform admin with no platformUsers document (made outside the
 * console) is allowed: the claim is what the Admin SDK granted.
 */
export async function requireActivePlatformAdmin(
  request: CallableRequest<unknown>,
): Promise<PlatformActor> {
  const uid = requirePlatformAdmin(request);
  const snapshot = await adminDb().doc(`platformUsers/${uid}`).get();
  if (snapshot.exists && snapshot.get('active') === false) {
    throw new HttpsError('permission-denied', 'This platform account is disabled.');
  }
  const email: unknown = request.auth?.token.email;
  return { uid, email: typeof email === 'string' ? email : '' };
}
