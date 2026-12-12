import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import {
  parseCompanyCounts,
  parsePlatformCompany,
  withCounts,
  type CompanyCounts,
  type PlatformCompany,
} from '../lib/platform';
import type { Loaded } from './useLoad';

export type PlatformCompaniesState =
  | { status: 'loading' }
  | { status: 'ready'; companies: PlatformCompany[] }
  | { status: 'error'; message: string };

/**
 * Every company in the console, live, with the distributor, rep and invoice
 * counts from companyStats. Both collections are readable only by platform admins.
 */
export function usePlatformCompanies(): PlatformCompaniesState {
  const [companies, setCompanies] = useState<Loaded<PlatformCompany[]>>({ status: 'loading' });
  const [counts, setCounts] = useState<ReadonlyMap<string, CompanyCounts>>(new Map());

  useEffect(
    () =>
      onSnapshot(
        collection(db, 'platformCompanies'),
        (snapshot) =>
          setCompanies({
            status: 'ready',
            value: snapshot.docs.map((doc) => parsePlatformCompany(doc.id, doc.data())),
          }),
        (error) => setCompanies({ status: 'error', message: error.message }),
      ),
    [],
  );

  useEffect(
    () =>
      onSnapshot(
        collection(db, 'companyStats'),
        (snapshot) => {
          const next = new Map<string, CompanyCounts>();
          for (const doc of snapshot.docs) {
            const own = parseCompanyCounts(doc.data());
            if (own) next.set(doc.id, own);
          }
          setCounts(next);
        },
        // The counts are a nicety: without them the list still shows.
        () => undefined,
      ),
    [],
  );

  return useMemo<PlatformCompaniesState>(() => {
    if (companies.status === 'loading') return { status: 'loading' };
    if (companies.status === 'error') return { status: 'error', message: companies.message };
    return { status: 'ready', companies: withCounts(companies.value, counts) };
  }, [companies, counts]);
}
