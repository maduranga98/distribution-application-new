import { collection, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import type { VehicleWrite } from '../lib/vehicles';

/**
 * Creates a vehicle. A vehicle is also a stock location, so its locationId is
 * its own document id and locationType is 'vehicle'. The assigned rep is set
 * afterwards through the assignVehicle function. Returns the new id.
 */
export async function createVehicle(
  companyId: string,
  actorUid: string,
  values: VehicleWrite,
): Promise<string> {
  const ref = doc(collection(db, 'companies', companyId, 'vehicles'));
  await setDoc(ref, {
    ...values,
    locationType: 'vehicle',
    locationId: ref.id,
    createdBy: actorUid,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

/** Updates the editable fields of a vehicle. Never changes its distributor or location. */
export async function updateVehicle(
  companyId: string,
  actorUid: string,
  id: string,
  values: Omit<VehicleWrite, 'distributorId'>,
): Promise<void> {
  await updateDoc(doc(db, 'companies', companyId, 'vehicles', id), {
    ...values,
    updatedBy: actorUid,
    updatedAt: serverTimestamp(),
  });
}
