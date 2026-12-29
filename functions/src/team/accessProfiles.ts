import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { adminAuth, adminDb } from '../admin';
import { AREAS, readOff, type Area } from '../auth/areas';
import { readCaller } from '../auth/caller';
import { loadCompanyMode } from '../auth/createUser';
import type { Caller } from '../auth/policy';
import { claimsFor } from '../auth/provision';
import { parseInput } from '../auth/schemas';
import { callable } from '../observe/log';

const id = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[^/]+$/);

export const saveAccessProfileSchema = z.object({
  id: id.nullish().transform((value) => value ?? null),
  name: z.string().trim().min(2).max(60),
  off: z.array(z.enum(AREAS)).max(AREAS.length),
});
export const deleteAccessProfileSchema = z.object({ id });
export const setUserAccessSchema = z.object({ uid: id, profileId: id.nullable() });

/** Only the owner defines what other people may do. */
async function requireOwner(db: Firestore, caller: Caller): Promise<void> {
  if (caller.role !== 'owner') {
    throw new HttpsError('permission-denied', 'Only the owner can change access profiles.');
  }
  await loadCompanyMode(db, caller);
}

async function audit(db: Firestore, caller: Caller, what: string, value: object): Promise<void> {
  await db
    .collection(`companies/${caller.companyId}/auditLog`)
    .add({
      at: FieldValue.serverTimestamp(),
      what,
      who: { uid: caller.uid, role: caller.role },
      old: {},
      new: value,
    })
    .catch(() => undefined);
}

/**
 * Writes a manager or store user's switched-off areas to their claims and user
 * document. claimsUpdatedAt makes an open session fetch the new claims.
 */
async function applyAccess(
  db: Firestore,
  companyId: string,
  uid: string,
  profileId: string | null,
  off: readonly Area[],
): Promise<void> {
  const ref = db.doc(`companies/${companyId}/users/${uid}`);
  const user = await ref.get();
  const role: unknown = user.get('role');
  if (!user.exists || (role !== 'manager' && role !== 'store')) {
    throw new HttpsError('failed-precondition', 'Only managers and store users take a profile.');
  }
  await adminAuth().setCustomUserClaims(
    uid,
    claimsFor({
      companyId,
      role,
      email: '',
      displayName: '',
      phone: null,
      distributorId: null,
      vehicleId: null,
      createdBy: '',
      off,
    }),
  );
  await ref.update({
    accessProfileId: profileId,
    accessOff: [...off],
    claimsUpdatedAt: FieldValue.serverTimestamp(),
  });
}

/** Creates or edits a profile and re-applies it to everyone who has it. */
export const saveAccessProfile = onCall<unknown, Promise<{ id: string }>>(
  callable('saveAccessProfile', async (request) => {
    const caller = readCaller(request);
    const db = adminDb();
    await requireOwner(db, caller);
    const input = parseInput(saveAccessProfileSchema, request.data);
    const off = readOff(input.off);
    const profiles = db.collection(`companies/${caller.companyId}/accessProfiles`);
    const ref = input.id ? profiles.doc(input.id) : profiles.doc();
    if (input.id && !(await ref.get()).exists) {
      throw new HttpsError('not-found', 'Profile not found.');
    }
    await ref.set(
      { name: input.name, off, updatedAt: FieldValue.serverTimestamp(), updatedBy: caller.uid },
      { merge: true },
    );
    const members = await db
      .collection(`companies/${caller.companyId}/users`)
      .where('accessProfileId', '==', ref.id)
      .get();
    for (const member of members.docs) {
      await applyAccess(db, caller.companyId, member.id, ref.id, off);
    }
    await audit(db, caller, 'accessProfile.save', { name: input.name, off });
    return { id: ref.id };
  }),
);

/** Removes a profile nobody has. */
export const deleteAccessProfile = onCall<unknown, Promise<{ id: string }>>(
  callable('deleteAccessProfile', async (request) => {
    const caller = readCaller(request);
    const db = adminDb();
    await requireOwner(db, caller);
    const input = parseInput(deleteAccessProfileSchema, request.data);
    const members = await db
      .collection(`companies/${caller.companyId}/users`)
      .where('accessProfileId', '==', input.id)
      .limit(1)
      .get();
    if (!members.empty) {
      throw new HttpsError(
        'failed-precondition',
        'Someone still has this profile. Change their access first.',
      );
    }
    await db.doc(`companies/${caller.companyId}/accessProfiles/${input.id}`).delete();
    await audit(db, caller, 'accessProfile.delete', { id: input.id });
    return { id: input.id };
  }),
);

/** Gives a manager or store user a profile, or full access again with null. */
export const setUserAccess = onCall<unknown, Promise<{ uid: string }>>(
  callable('setUserAccess', async (request) => {
    const caller = readCaller(request);
    const db = adminDb();
    await requireOwner(db, caller);
    const { uid, profileId } = parseInput(setUserAccessSchema, request.data);
    let off: Area[] = [];
    if (profileId) {
      const profile = await db
        .doc(`companies/${caller.companyId}/accessProfiles/${profileId}`)
        .get();
      if (!profile.exists) throw new HttpsError('not-found', 'Profile not found.');
      off = readOff(profile.get('off'));
    }
    await applyAccess(db, caller.companyId, uid, profileId, off);
    await audit(db, caller, 'user.setAccess', { userId: uid, profileId });
    return { uid };
  }),
);
