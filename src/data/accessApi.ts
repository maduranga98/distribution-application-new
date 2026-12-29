import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import type { Area } from '../lib/accessAreas';

const saveCall = httpsCallable<{ id: string | null; name: string; off: Area[] }, { id: string }>(
  functions,
  'saveAccessProfile',
);
const deleteCall = httpsCallable<{ id: string }, { id: string }>(functions, 'deleteAccessProfile');
const setCall = httpsCallable<{ uid: string; profileId: string | null }, { uid: string }>(
  functions,
  'setUserAccess',
);

export async function saveAccessProfile(
  id: string | null,
  name: string,
  off: Area[],
): Promise<void> {
  await saveCall({ id, name, off });
}

export async function deleteAccessProfile(id: string): Promise<void> {
  await deleteCall({ id });
}

/** Gives a manager or store user a profile; null restores full access. */
export async function setUserAccess(uid: string, profileId: string | null): Promise<void> {
  await setCall({ uid, profileId });
}
