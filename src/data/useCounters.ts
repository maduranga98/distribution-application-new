import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';

export type CountersState =
  | { status: 'loading' }
  /** `last` maps a counter key to the last number issued (missing = none yet). */
  | { status: 'ready'; last: Readonly<Record<string, number>> }
  | { status: 'error'; message: string };

type Stored = { companyId: string; result: CountersState };

/**
 * Live document counters at companies/{companyId}/counters/{key}, each holding
 * `value`, the last number issued. Written only by the counter Cloud Function.
 */
export function useCounters(companyId: string | null): CountersState {
  const [stored, setStored] = useState<Stored | null>(null);

  useEffect(() => {
    if (!companyId) return;
    return onSnapshot(
      collection(db, 'companies', companyId, 'counters'),
      (snapshot) => {
        const last: Record<string, number> = {};
        for (const counter of snapshot.docs) {
          const value: unknown = counter.data().value;
          if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
            last[counter.id] = value;
          }
        }
        setStored({ companyId, result: { status: 'ready', last } });
      },
      (error) => setStored({ companyId, result: { status: 'error', message: error.message } }),
    );
  }, [companyId]);

  if (!companyId || stored?.companyId !== companyId) return { status: 'loading' };
  return stored.result;
}
