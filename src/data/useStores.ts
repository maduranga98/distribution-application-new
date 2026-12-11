import { useCallback } from 'react';
import { collection } from 'firebase/firestore';
import { db } from '../firebase';
import { parseStore, type Store } from '../lib/stores';
import { useLiveQuery, type LiveList } from './useLive';

/** Live list of every store in the company, with all its fields. */
export function useStoreList(companyId: string | null): LiveList<Store> {
  const createQuery = useCallback(
    () => collection(db, 'companies', companyId ?? '', 'stores'),
    [companyId],
  );
  return useLiveQuery(companyId ? `${companyId}/stores/all` : null, createQuery, parseStore);
}
