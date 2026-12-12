import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { adminDb } from '../admin';
import { readCaller } from '../auth/caller';
import { loadCompanyMode } from '../auth/createUser';
import { canAdministerUsers, canManageScope } from '../auth/policy';
import { assignVehicleSchema, parseInput } from '../auth/schemas';
import { applyRepVehicle } from './vehicles';

export type AssignVehicleResult = { vehicleId: string; repId: string | null };

/**
 * Assigns a vehicle to a rep, or unassigns it (repId null). The rep's previous
 * vehicle is released, and the rep's claims and users document follow.
 */
export const assignVehicle = onCall<unknown, Promise<AssignVehicleResult>>(
  callable('assignVehicle', async (request) => {
    const caller = readCaller(request);
    if (!canAdministerUsers(caller.role)) {
      throw new HttpsError('permission-denied', 'You cannot assign vehicles.');
    }
    const { vehicleId, repId } = parseInput(assignVehicleSchema, request.data);

    const db = adminDb();
    await loadCompanyMode(db, caller);

    const vehicle = await db.doc(`companies/${caller.companyId}/vehicles/${vehicleId}`).get();
    if (!vehicle.exists) throw new HttpsError('not-found', 'Vehicle not found.');
    const distributorId: unknown = vehicle.get('distributorId');
    if (!canManageScope(caller, typeof distributorId === 'string' ? distributorId : null)) {
      throw new HttpsError('permission-denied', 'You cannot change this vehicle.');
    }

    if (repId) {
      await applyRepVehicle(db, caller.companyId, repId, vehicleId, caller.uid);
      return { vehicleId, repId };
    }

    const holder: unknown = vehicle.get('repId');
    if (typeof holder === 'string' && holder) {
      await applyRepVehicle(db, caller.companyId, holder, null, caller.uid);
    }
    return { vehicleId, repId: null };
  }),
);
