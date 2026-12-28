import {
  FieldValue,
  type DocumentData,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { previousDate } from '../closing/dates';

/**
 * Posting a loading hands its vehicle to the rep named on it. This is the read
 * half, run inside the posting transaction: it returns the writes to make, so
 * that every read happens before the first write.
 */

export type Assignment = {
  /** Reps whose vehicle changed, so their claims must be refreshed. */
  reps: string[];
  write: () => void;
};

const NOTHING: Assignment = { reps: [], write: () => undefined };

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * A rep cannot be taken off a vehicle while its day is open: a loading posted on
 * the loading's date, or the day before, with no closing (or a rejected one).
 * Their phone could no longer close it.
 */
async function hasOpenDay(
  tx: Transaction,
  companyRef: FirebaseFirestore.DocumentReference<DocumentData>,
  vehicleId: string,
  date: string,
): Promise<boolean> {
  for (const day of [date, previousDate(date)]) {
    const [posted, closing] = await Promise.all([
      tx.get(
        companyRef
          .collection('loadings')
          .where('vehicleId', '==', vehicleId)
          .where('date', '==', day)
          .where('status', '==', 'posted')
          .limit(1),
      ),
      tx.get(companyRef.collection('dayClosings').doc(`${vehicleId}_${day}`)),
    ]);
    if (!posted.empty && (!closing.exists || closing.get('status') === 'rejected')) return true;
  }
  return false;
}

export async function planAssignment(
  tx: Transaction,
  db: Firestore,
  input: {
    companyId: string;
    distributorId: string;
    vehicleId: string;
    repId: string;
    date: string;
    actorUid: string;
    vehicle: FirebaseFirestore.DocumentSnapshot;
  },
): Promise<Assignment> {
  const { companyId, distributorId, vehicleId, repId, date, actorUid, vehicle } = input;
  if (repId === '') return NOTHING;
  const companyRef = db.doc(`companies/${companyId}`);
  const users = companyRef.collection('users');
  const vehicles = companyRef.collection('vehicles');

  const rep = await tx.get(users.doc(repId));
  if (
    !rep.exists ||
    rep.get('role') !== 'rep' ||
    rep.get('active') === false ||
    rep.get('distributorId') !== distributorId
  ) {
    throw new HttpsError('failed-precondition', 'Choose an active rep of this distributor.', {
      code: 'rep_unavailable',
    });
  }

  const holder = text(vehicle.get('repId'));
  const previous = text(rep.get('vehicleId'));
  if (holder === repId && previous === vehicleId) return NOTHING;

  const leaving = previous !== '' && previous !== vehicleId ? previous : '';
  const displaced = holder !== '' && holder !== repId ? holder : '';

  if (leaving !== '' && (await hasOpenDay(tx, companyRef, leaving, date))) {
    throw new HttpsError(
      'failed-precondition',
      'This rep has not closed the day on their other vehicle.',
      { code: 'rep_day_open' },
    );
  }
  if (displaced !== '' && (await hasOpenDay(tx, companyRef, vehicleId, date))) {
    throw new HttpsError('failed-precondition', 'The rep on this vehicle has not closed the day.', {
      code: 'vehicle_day_open',
    });
  }

  const [old, other] = await Promise.all([
    leaving === '' ? Promise.resolve(null) : tx.get(vehicles.doc(leaving)),
    displaced === '' ? Promise.resolve(null) : tx.get(users.doc(displaced)),
  ]);

  return {
    reps: displaced === '' || !other?.exists ? [repId] : [repId, displaced],
    write: () => {
      const stamp = { updatedAt: FieldValue.serverTimestamp(), updatedBy: actorUid };
      tx.update(vehicle.ref, { repId, ...stamp });
      if (old?.exists && old.get('repId') === repId) tx.update(old.ref, { repId: null, ...stamp });
      tx.update(rep.ref, { vehicleId, claimsUpdatedAt: FieldValue.serverTimestamp() });
      if (other?.exists && other.get('vehicleId') === vehicleId) {
        tx.update(other.ref, { vehicleId: null, claimsUpdatedAt: FieldValue.serverTimestamp() });
      }
    },
  };
}
