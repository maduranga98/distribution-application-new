import { useCallback } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { isRecord, readText } from '../lib/readers';
import { useLoad, type Loaded } from './useLoad';

/**
 * The document numbers of some invoices or bills (id -> number), read once.
 * An invoice the caller cannot read keeps its id as its number.
 */
export function useInvoiceNumbers(
  companyId: string | null,
  ids: readonly string[],
): Loaded<ReadonlyMap<string, string>> {
  const unique = [...new Set(ids)].sort();
  const key = companyId && unique.length > 0 ? `numbers/${companyId}/${unique.join(',')}` : null;
  const load = useCallback(async () => {
    const entries = await Promise.all(
      unique.map(async (id): Promise<[string, string]> => {
        try {
          const snapshot = await getDoc(doc(db, 'companies', companyId ?? '', 'invoices', id));
          const data: unknown = snapshot.data();
          const number = isRecord(data) ? readText(data, 'billNo') || readText(data, 'number') : '';
          return [id, number || id];
        } catch {
          return [id, id];
        }
      }),
    );
    return new Map(entries) as ReadonlyMap<string, string>;
    // `key` already encodes the company and the ids.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const { state } = useLoad(key, load);
  if (key === null) return { status: 'ready', value: new Map() };
  return state;
}
