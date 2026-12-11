import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import type { CreateUserPayload, UpdateUserPayload } from '../lib/teamUsers';

export type CreatedUser = {
  uid: string;
  /** The Auth login; for a rep the synthetic address, which is never shown. */
  email: string;
  role: string;
  repCode: string | null;
  /** Shown once. */
  temporaryPassword: string;
};

export type PasswordReset = { uid: string; temporaryPassword: string };
export type VoidedBlock = { blockId: string; used: number; voided: number };

const createUserCall = httpsCallable<CreateUserPayload, CreatedUser>(functions, 'createUser');
const updateUserCall = httpsCallable<
  UpdateUserPayload,
  { uid: string; role: string; repCode: string | null }
>(functions, 'updateUser');
const resetPasswordCall = httpsCallable<{ uid: string }, PasswordReset>(
  functions,
  'resetUserPassword',
);
const setActiveCall = httpsCallable<
  { uid: string; active: boolean },
  { uid: string; active: boolean }
>(functions, 'setUserActive');
const signInsCall = httpsCallable<
  Record<string, never>,
  { signIns: Record<string, string | null> }
>(functions, 'listUserSignIns');
const assignVehicleCall = httpsCallable<
  { vehicleId: string; repId: string | null },
  { vehicleId: string; repId: string | null }
>(functions, 'assignVehicle');
const voidBlockCall = httpsCallable<{ repId: string; blockId: string }, VoidedBlock>(
  functions,
  'voidInvoiceBlock',
);
const revokeDeviceCall = httpsCallable<
  { repId: string; deviceId: string; revoked: boolean },
  { deviceId: string; revoked: boolean }
>(functions, 'revokeRepDevice');

/** The Firebase error code without the "functions/" prefix, or 'unknown'. */
export function apiErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code: unknown }).code;
    if (typeof code === 'string') return code.replace(/^functions\//, '');
  }
  return 'unknown';
}

/** Creates a user. The company comes from the caller's claims on the server. */
export async function createTeamUser(payload: CreateUserPayload): Promise<CreatedUser> {
  return (await createUserCall(payload)).data;
}

export async function updateTeamUser(payload: UpdateUserPayload): Promise<void> {
  await updateUserCall(payload);
}

/** Sets a new temporary password and returns it once. */
export async function resetUserPassword(uid: string): Promise<PasswordReset> {
  return (await resetPasswordCall({ uid })).data;
}

export async function setUserActive(uid: string, active: boolean): Promise<void> {
  await setActiveCall({ uid, active });
}

/** Last sign-in time per user the caller may see; null when never. */
export async function fetchSignIns(): Promise<Map<string, Date | null>> {
  const { data } = await signInsCall({});
  return new Map(
    Object.entries(data.signIns).map(([uid, iso]) => [uid, iso ? new Date(iso) : null]),
  );
}

export async function assignVehicle(vehicleId: string, repId: string | null): Promise<void> {
  await assignVehicleCall({ vehicleId, repId });
}

export async function voidInvoiceBlock(repId: string, blockId: string): Promise<VoidedBlock> {
  return (await voidBlockCall({ repId, blockId })).data;
}

export async function setDeviceRevoked(
  repId: string,
  deviceId: string,
  revoked: boolean,
): Promise<void> {
  await revokeDeviceCall({ repId, deviceId, revoked });
}
