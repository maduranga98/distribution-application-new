import { useCallback } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { parseTarget, type Target } from '../lib/targets';
import { useLiveQuery, type LiveList } from './useLive';

const parse = (id: string, data: unknown): Target => parseTarget(id, data);

/**
 * The targets of one month, live. A distributor passes its own id (the rules
 * require the filter); company staff pass null for every distributor. The
 * (distributorId, month) pair uses two equality filters, so no composite index.
 */
export function useTargets(
  companyId: string | null,
  distributorId: string | null,
  month: string,
): LiveList<Target> {
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'targets');
    return distributorId === null
      ? query(ref, where('month', '==', month))
      : query(ref, where('distributorId', '==', distributorId), where('month', '==', month));
  }, [companyId, distributorId, month]);
  return useLiveQuery(
    companyId ? `${companyId}/targets/${distributorId ?? 'all'}/${month}` : null,
    createQuery,
    parse,
  );
}

/** One-time read of a month's targets, for reports. */
export async function loadTargets(
  companyId: string,
  distributorId: string | null,
  month: string,
): Promise<Target[]> {
  const ref = collection(db, 'companies', companyId, 'targets');
  const snapshot = await getDocs(
    distributorId === null
      ? query(ref, where('month', '==', month))
      : query(ref, where('distributorId', '==', distributorId), where('month', '==', month)),
  );
  return snapshot.docs.map((item) => parseTarget(item.id, item.data()));
}
