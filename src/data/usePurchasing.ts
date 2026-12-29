import { useCallback } from 'react';
import { collection, limit, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import {
  parsePurchaseOrder,
  parsePurchaseReceipt,
  parseSupplier,
  type PurchaseOrder,
  type PurchaseReceipt,
  type Supplier,
} from '../lib/purchasing';
import { useLiveQuery, type LiveList } from './useLive';

/** Most orders and receipts read; the newest are kept. */
export const PURCHASING_LIMIT = 1000;

/** Every supplier. Owner, manager and store only. */
export function useSuppliers(companyId: string): LiveList<Supplier> {
  const createQuery = useCallback(
    () => collection(db, 'companies', companyId, 'suppliers'),
    [companyId],
  );
  return useLiveQuery(`${companyId}/suppliers`, createQuery, parseSupplier);
}

export function usePurchaseOrders(companyId: string): LiveList<PurchaseOrder> {
  const createQuery = useCallback(
    () =>
      query(
        collection(db, 'companies', companyId, 'purchaseOrders'),
        orderBy('createdAt', 'desc'),
        limit(PURCHASING_LIMIT),
      ),
    [companyId],
  );
  return useLiveQuery(`${companyId}/purchaseOrders`, createQuery, parsePurchaseOrder);
}

export function usePurchaseReceipts(companyId: string): LiveList<PurchaseReceipt> {
  const createQuery = useCallback(
    () =>
      query(
        collection(db, 'companies', companyId, 'purchaseReceipts'),
        orderBy('createdAt', 'desc'),
        limit(PURCHASING_LIMIT),
      ),
    [companyId],
  );
  return useLiveQuery(`${companyId}/purchaseReceipts`, createQuery, parsePurchaseReceipt);
}
