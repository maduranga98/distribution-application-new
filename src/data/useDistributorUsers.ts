import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { isRecord, readBool, readText } from '../lib/readers';

export type DistributorUser = {
  uid: string;
  displayName: string;
  email: string;
  phone: string;
  role: string;
  active: boolean;
};

export type DistributorUsersState =
  | { status: 'loading' }
  | { status: 'ready'; users: DistributorUser[] }
  | { status: 'error'; message: string };

type Stored = { key: string; result: DistributorUsersState };

/** Live logins (users documents) whose claims point at this distributor. */
export function useDistributorUsers(
  companyId: string | null,
  distributorId: string | null,
): DistributorUsersState {
  const [stored, setStored] = useState<Stored | null>(null);
  const key = companyId && distributorId ? `${companyId}/${distributorId}` : null;

  useEffect(() => {
    if (!companyId || !distributorId || !key) return;
    return onSnapshot(
      query(
        collection(db, 'companies', companyId, 'users'),
        where('distributorId', '==', distributorId),
      ),
      (snapshot) => {
        const users = snapshot.docs
          .map((item): DistributorUser => {
            const data: Record<string, unknown> = isRecord(item.data()) ? item.data() : {};
            return {
              uid: item.id,
              displayName: readText(data, 'displayName'),
              email: readText(data, 'email'),
              phone: readText(data, 'phone'),
              role: readText(data, 'role'),
              active: readBool(data, 'active', true),
            };
          })
          .filter((user) => user.email !== '')
          .sort((a, b) => a.displayName.localeCompare(b.displayName));
        setStored({ key, result: { status: 'ready', users } });
      },
      (error) => setStored({ key, result: { status: 'error', message: error.message } }),
    );
  }, [companyId, distributorId, key]);

  if (!key || stored?.key !== key) return { status: 'loading' };
  return stored.result;
}
