import { useCallback, useMemo } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { parseInvoiceSource } from '../lib/financeSources';
import type { OpenBill } from '../lib/payments';
import { oldestFirst } from '../lib/payments';
import { useLiveQuery, type LiveList } from './useLive';

type Row = OpenBill | null;

function parseOpen(id: string, data: unknown): Row {
  const source = parseInvoiceSource(id, data);
  if (!source || source.kind !== 'bill' || source.cancelled || source.due <= 0) return null;
  return {
    id,
    number: source.number,
    date: source.date,
    dueDate: source.dueDate,
    total: source.total,
    due: source.due,
  };
}

/**
 * A distributor's unpaid bills, oldest first, live. Equality filters only, so
 * no composite index is needed.
 */
export function useOpenBills(
  companyId: string | null,
  distributorId: string | null,
): { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; bills: OpenBill[] } {
  const createQuery = useCallback(
    () =>
      query(
        collection(db, 'companies', companyId ?? '', 'invoices'),
        where('distributorId', '==', distributorId ?? ''),
        where('type', '==', 'distributor_sale'),
        where('status', 'in', ['issued', 'part_paid']),
      ),
    [companyId, distributorId],
  );
  const list: LiveList<Row> = useLiveQuery(
    companyId && distributorId ? `openBills/${companyId}/${distributorId}` : null,
    createQuery,
    parseOpen,
  );
  return useMemo(() => {
    if (list.status !== 'ready') return list;
    const bills = list.rows.filter((row): row is OpenBill => row !== null);
    return { status: 'ready' as const, bills: oldestFirst(bills) };
  }, [list]);
}
