import { useCallback } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { isRecord, readBool, readText } from '../lib/readers';
import { useLiveQuery, type LiveList } from './useLive';

export type StaffUser = {
  uid: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
};

function parseStaffUser(uid: string, raw: unknown): StaffUser {
  const data = isRecord(raw) ? raw : {};
  return {
    uid,
    name: readText(data, 'displayName'),
    email: readText(data, 'email'),
    role: readText(data, 'role'),
    active: readBool(data, 'active', true),
  };
}

/** A person's name for a list: the display name, else the email. */
export function staffLabel(user: Pick<StaffUser, 'name' | 'email'>): string {
  return user.name || user.email;
}

/**
 * Company-side logins (owner, manager, store) who can be named as the manager
 * of a store. Only owners and managers may read the users collection, so pass
 * null for any other role.
 */
export function useStaffUsers(companyId: string | null): LiveList<StaffUser> {
  const createQuery = useCallback(
    () =>
      query(
        collection(db, 'companies', companyId ?? '', 'users'),
        where('role', 'in', ['owner', 'manager', 'store']),
      ),
    [companyId],
  );
  return useLiveQuery(companyId ? `${companyId}/users/staff` : null, createQuery, parseStaffUser);
}
