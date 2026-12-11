import { useCallback } from 'react';
import { collection, doc, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import {
  BILL_TYPE,
  parseAllocation,
  parseBill,
  type Bill,
  type PaymentAllocation,
} from '../lib/bills';
import { useLiveDoc, useLiveQuery, type LiveDoc, type LiveList } from './useLive';

/** Most bills read for the list, newest first. */
export const BILLS_LIMIT = 500;

/**
 * Distributor bills, newest first. They are the invoices of type
 * 'distributor_sale'. A distributor's query is filtered to its own id (the
 * rules refuse any other); owner and manager read every bill. Needs the
 * composite indexes on invoices (type, createdAt) and (distributorId, type,
 * createdAt) in firestore.indexes.json.
 */
export function useBills(companyId: string | null, distributorId: string | null): LiveList<Bill> {
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'invoices');
    return distributorId === null
      ? query(ref, where('type', '==', BILL_TYPE), orderBy('createdAt', 'desc'), limit(BILLS_LIMIT))
      : query(
          ref,
          where('distributorId', '==', distributorId),
          where('type', '==', BILL_TYPE),
          orderBy('createdAt', 'desc'),
          limit(BILLS_LIMIT),
        );
  }, [companyId, distributorId]);
  return useLiveQuery(
    companyId ? `${companyId}/bills/${distributorId ?? 'all'}` : null,
    createQuery,
    parseBill,
  );
}

/** One bill, live, so its status and balance follow the payments. */
export function useBill(companyId: string | null, id: string | null): LiveDoc<Bill> {
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'invoices', id ?? ''),
    [companyId, id],
  );
  return useLiveDoc(companyId && id ? `${companyId}/bill/${id}` : null, createRef, parseBill);
}

/**
 * The payments allocated to one bill. A distributor's query also names its
 * own distributorId, which the rules need to allow the read.
 */
export function useBillAllocations(
  companyId: string | null,
  billId: string | null,
  distributorId: string | null,
): LiveList<PaymentAllocation> {
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'paymentAllocations');
    return distributorId === null
      ? query(ref, where('billId', '==', billId ?? ''))
      : query(
          ref,
          where('billId', '==', billId ?? ''),
          where('distributorId', '==', distributorId),
        );
  }, [companyId, billId, distributorId]);
  return useLiveQuery(
    companyId && billId ? `${companyId}/allocations/${billId}/${distributorId ?? 'all'}` : null,
    createQuery,
    parseAllocation,
  );
}
