import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { parseDistributor, type Distributor } from '../lib/distributors';

export type DistributorsState =
  | { status: 'loading' }
  | { status: 'ready'; distributors: Distributor[] }
  | { status: 'error'; message: string };

type Stored<T> = { key: string; result: T };

/** Live list of every distributor in the company, sorted by name. */
export function useDistributors(companyId: string | null): DistributorsState {
  const [stored, setStored] = useState<Stored<DistributorsState> | null>(null);

  useEffect(() => {
    if (!companyId) return;
    return onSnapshot(
      collection(db, 'companies', companyId, 'distributors'),
      (snapshot) => {
        const distributors = snapshot.docs
          .map((item) => parseDistributor(item.id, item.data()))
          .sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
        setStored({ key: companyId, result: { status: 'ready', distributors } });
      },
      (error) => setStored({ key: companyId, result: { status: 'error', message: error.message } }),
    );
  }, [companyId]);

  if (!companyId || stored?.key !== companyId) return { status: 'loading' };
  return stored.result;
}

export type DistributorState =
  | { status: 'loading' }
  | { status: 'ready'; distributor: Distributor }
  | { status: 'missing' }
  | { status: 'error'; message: string };

/** Live single distributor. */
export function useDistributor(companyId: string | null, id: string | null): DistributorState {
  const [stored, setStored] = useState<Stored<DistributorState> | null>(null);
  const key = companyId && id ? `${companyId}/${id}` : null;

  useEffect(() => {
    if (!companyId || !id || !key) return;
    return onSnapshot(
      doc(db, 'companies', companyId, 'distributors', id),
      (snapshot) =>
        setStored({
          key,
          result: snapshot.exists()
            ? { status: 'ready', distributor: parseDistributor(snapshot.id, snapshot.data()) }
            : { status: 'missing' },
        }),
      (error) => setStored({ key, result: { status: 'error', message: error.message } }),
    );
  }, [companyId, id, key]);

  if (!key || stored?.key !== key) return { status: 'loading' };
  return stored.result;
}

/**
 * The distributors this user may read. A distributor passes its own id and gets
 * a list of one: the rules refuse it the whole collection.
 */
export function useVisibleDistributors(
  companyId: string | null,
  ownId: string | null,
): DistributorsState {
  const all = useDistributors(ownId ? null : companyId);
  const own = useDistributor(ownId ? companyId : null, ownId);
  return useMemo<DistributorsState>(() => {
    if (!ownId) return all;
    if (own.status === 'ready') return { status: 'ready', distributors: [own.distributor] };
    if (own.status === 'missing') return { status: 'ready', distributors: [] };
    return own;
  }, [ownId, all, own]);
}
