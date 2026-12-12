import { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { t } from '../lib/i18n';
import {
  parseCompanyCounts,
  parsePlatformCompany,
  type CompanyCounts,
  type PlatformCompany,
} from '../lib/platform';

export type PlatformCompanyState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'ready'; company: PlatformCompany }
  | { status: 'error'; message: string };

type Stored = { companyId: string; result: PlatformCompanyState };
type StoredCounts = { companyId: string; counts: CompanyCounts | null };

/** One company of the console, live, with its counts. */
export function usePlatformCompany(companyId: string | null): PlatformCompanyState {
  const [stored, setStored] = useState<Stored | null>(null);
  const [storedCounts, setStoredCounts] = useState<StoredCounts | null>(null);

  useEffect(() => {
    if (!companyId) return;
    return onSnapshot(
      doc(db, 'platformCompanies', companyId),
      (snapshot) =>
        setStored({
          companyId,
          result: snapshot.exists()
            ? { status: 'ready', company: parsePlatformCompany(snapshot.id, snapshot.data()) }
            : { status: 'missing' },
        }),
      (error) =>
        setStored({
          companyId,
          result: { status: 'error', message: error.message || t('error.generic') },
        }),
    );
  }, [companyId]);

  useEffect(() => {
    if (!companyId) return;
    return onSnapshot(
      doc(db, 'companyStats', companyId),
      (snapshot) => setStoredCounts({ companyId, counts: parseCompanyCounts(snapshot.data()) }),
      () => undefined,
    );
  }, [companyId]);

  return useMemo<PlatformCompanyState>(() => {
    if (!companyId || stored?.companyId !== companyId) return { status: 'loading' };
    if (stored.result.status !== 'ready') return stored.result;
    const counts = storedCounts?.companyId === companyId ? storedCounts.counts : null;
    return {
      status: 'ready',
      company: counts ? { ...stored.result.company, ...counts } : stored.result.company,
    };
  }, [companyId, stored, storedCounts]);
}
