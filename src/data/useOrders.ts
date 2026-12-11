import { useCallback } from 'react';
import { collection, doc, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { parseOrder, type Order } from '../lib/orders';
import { useLiveDoc, useLiveQuery, type LiveDoc, type LiveList } from './useLive';

/** Most orders read for the list, newest first. */
export const ORDERS_LIMIT = 500;

/**
 * Orders, newest first. A distributor's query is filtered to its own id (the
 * rules refuse any other); owner, manager and store read every order. Needs
 * the composite index on orders (distributorId, createdAt) in
 * firestore.indexes.json.
 */
export function useOrders(companyId: string | null, distributorId: string | null): LiveList<Order> {
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'orders');
    return distributorId === null
      ? query(ref, orderBy('createdAt', 'desc'), limit(ORDERS_LIMIT))
      : query(
          ref,
          where('distributorId', '==', distributorId),
          orderBy('createdAt', 'desc'),
          limit(ORDERS_LIMIT),
        );
  }, [companyId, distributorId]);
  return useLiveQuery(
    companyId ? `${companyId}/orders/${distributorId ?? 'all'}` : null,
    createQuery,
    parseOrder,
  );
}

/** One order, live, so its status and timeline update as the functions move it. */
export function useOrder(companyId: string | null, id: string | null): LiveDoc<Order> {
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'orders', id ?? ''),
    [companyId, id],
  );
  return useLiveDoc(companyId && id ? `${companyId}/orders/${id}` : null, createRef, parseOrder);
}
