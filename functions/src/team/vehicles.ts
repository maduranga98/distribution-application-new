import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { adminAuth } from '../admin';
import { claimsFor } from '../auth/provision';
import { isRole } from '../auth/roles';

/**
 * Gives a rep a vehicle (or none), keeping the three places that record it in
 * step in one transaction: vehicles/{id}.repId, the old vehicle's repId, and
 * users/{uid}.vehicleId. Then refreshes the rep's custom claims, which carry
 * vehicleId, and stamps claimsUpdatedAt so an open session picks them up.
 *
 * A vehicle that already belongs to another rep is refused: unassign it first.
 */
export async function applyRepVehicle(
  db: Firestore,
  companyId: string,
  repId: string,
  nextVehicleId: string | null,
  actorUid: string,
): Promise<void> {
  const userRef = db.doc(`companies/${companyId}/users/${repId}`);

  const claimsSource = await db.runTransaction(async (tx) => {
    const user = await tx.get(userRef);
    const role: unknown = user.get('role');
    if (!user.exists || role !== 'rep') throw new HttpsError('not-found', 'Rep not found.');
    const distributorId: unknown = user.get('distributorId');
    const previousId: unknown = user.get('vehicleId');
    const previous = typeof previousId === 'string' && previousId ? previousId : null;

    const nextRef = nextVehicleId
      ? db.doc(`companies/${companyId}/vehicles/${nextVehicleId}`)
      : null;
    const previousRef =
      previous && previous !== nextVehicleId
        ? db.doc(`companies/${companyId}/vehicles/${previous}`)
        : null;
    const [next, old] = await Promise.all([
      nextRef ? tx.get(nextRef) : Promise.resolve(null),
      previousRef ? tx.get(previousRef) : Promise.resolve(null),
    ]);

    if (next) {
      if (!next.exists || next.get('active') === false) {
        throw new HttpsError('invalid-argument', 'Unknown or inactive vehicle.');
      }
      if (next.get('distributorId') !== distributorId) {
        throw new HttpsError('invalid-argument', 'Unknown vehicle for this distributor.');
      }
      const holder: unknown = next.get('repId');
      if (typeof holder === 'string' && holder && holder !== repId) {
        throw new HttpsError(
          'failed-precondition',
          'This vehicle is assigned to another rep. Unassign it first.',
        );
      }
    }

    const stamp = { updatedAt: FieldValue.serverTimestamp(), updatedBy: actorUid };
    if (old?.exists && old.get('repId') === repId && previousRef) {
      tx.update(previousRef, { repId: null, ...stamp });
    }
    if (next && nextRef) tx.update(nextRef, { repId, ...stamp });
    tx.update(userRef, { vehicleId: nextVehicleId, claimsUpdatedAt: FieldValue.serverTimestamp() });

    return { role, distributorId };
  });

  if (!isRole(claimsSource.role)) return;
  await adminAuth().setCustomUserClaims(
    repId,
    claimsFor({
      companyId,
      role: claimsSource.role,
      email: '',
      displayName: '',
      phone: null,
      distributorId:
        typeof claimsSource.distributorId === 'string' ? claimsSource.distributorId : null,
      vehicleId: nextVehicleId,
      createdBy: actorUid,
    }),
  );
}

/**
 * Sets a rep's claims from their users document, then stamps claimsUpdatedAt so
 * an open session picks them up. Safe to repeat; an account that no longer
 * exists is left alone.
 */
export async function refreshRepClaims(
  db: Firestore,
  companyId: string,
  repId: string,
  actorUid: string,
): Promise<void> {
  const userRef = db.doc(`companies/${companyId}/users/${repId}`);
  const user = await userRef.get();
  const distributorId: unknown = user.get('distributorId');
  const vehicleId: unknown = user.get('vehicleId');
  if (!user.exists || user.get('role') !== 'rep') return;
  try {
    await adminAuth().setCustomUserClaims(
      repId,
      claimsFor({
        companyId,
        role: 'rep',
        email: '',
        displayName: '',
        phone: null,
        distributorId: typeof distributorId === 'string' ? distributorId : null,
        vehicleId: typeof vehicleId === 'string' && vehicleId ? vehicleId : null,
        createdBy: actorUid,
      }),
    );
  } catch (error) {
    if ((error as { code?: unknown }).code === 'auth/user-not-found') return;
    throw error;
  }
  await userRef.update({ claimsUpdatedAt: FieldValue.serverTimestamp() });
}
