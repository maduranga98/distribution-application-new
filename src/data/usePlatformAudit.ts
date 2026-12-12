import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { parseAuditEntry, type PlatformAuditEntry } from '../lib/platform';
import type { Loaded } from './useLoad';

type Stored = { companyId: string; result: Loaded<PlatformAuditEntry[]> };

const AUDIT_LIMIT = 200;

/** The latest platform audit entries about one company, newest first. */
export function usePlatformAudit(companyId: string | null): Loaded<PlatformAuditEntry[]> {
  const [stored, setStored] = useState<Stored | null>(null);

  useEffect(() => {
    if (!companyId) return;
    return onSnapshot(
      query(
        collection(db, 'platformAuditLog'),
        where('companyId', '==', companyId),
        orderBy('at', 'desc'),
        limit(AUDIT_LIMIT),
      ),
      (snapshot) =>
        setStored({
          companyId,
          result: {
            status: 'ready',
            value: snapshot.docs.map((doc) => parseAuditEntry(doc.id, doc.data())),
          },
        }),
      (error) => setStored({ companyId, result: { status: 'error', message: error.message } }),
    );
  }, [companyId]);

  if (!companyId || stored?.companyId !== companyId) return { status: 'loading' };
  return stored.result;
}
