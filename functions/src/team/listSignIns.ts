import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { adminAuth, adminDb } from '../admin';
import { readCaller } from '../auth/caller';
import { loadCompanyMode } from '../auth/createUser';
import { canAdministerUsers } from '../auth/policy';

export type ListSignInsResult = {
  /** uid to the last sign-in time (ISO 8601), or null when the user never signed in. */
  signIns: Record<string, string | null>;
};

/** getUsers accepts at most 100 identifiers per call. */
const AUTH_BATCH = 100;

/**
 * The user's last sign-in as ISO 8601, or null when they never signed in.
 * Auth may report the creation time for an account nobody has used, so a
 * sign-in that is not after creation counts as none.
 */
export function signInTime(metadata: {
  creationTime: string;
  lastSignInTime: string;
}): string | null {
  if (!metadata.lastSignInTime) return null;
  const last = new Date(metadata.lastSignInTime).getTime();
  const created = new Date(metadata.creationTime).getTime();
  if (Number.isNaN(last) || last <= 0) return null;
  if (!Number.isNaN(created) && last <= created) return null;
  return new Date(last).toISOString();
}

/**
 * Last sign-in time of the users the caller can see. Auth holds it, not
 * Firestore, so this reads it server-side. Owners and managers get the whole
 * company; a distributor gets only the users of its own distributor.
 */
export const listUserSignIns = onCall<unknown, Promise<ListSignInsResult>>(
  callable('listUserSignIns', async (request) => {
    const caller = readCaller(request);
    if (!canAdministerUsers(caller.role)) {
      throw new HttpsError('permission-denied', 'You cannot see users.');
    }
    const db = adminDb();
    await loadCompanyMode(db, caller);

    const users = db.collection(`companies/${caller.companyId}/users`);
    const scoped =
      caller.role === 'distributor'
        ? users.where('distributorId', '==', caller.distributorId ?? '')
        : users;
    const snapshot = await scoped.select().get();
    const uids = snapshot.docs.map((doc) => doc.id);

    const signIns: Record<string, string | null> = {};
    const auth = adminAuth();
    for (let index = 0; index < uids.length; index += AUTH_BATCH) {
      const batch = uids.slice(index, index + AUTH_BATCH);
      const result = await auth.getUsers(batch.map((uid) => ({ uid })));
      for (const record of result.users) {
        signIns[record.uid] = signInTime(record.metadata);
      }
    }
    for (const uid of uids) signIns[uid] ??= null;
    return { signIns };
  }),
);
