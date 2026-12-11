import { useEffect, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type DocumentData,
  type QueryConstraint,
} from 'firebase/firestore';
import { db } from '../firebase';
import { CLOSED_ORDER_STATUSES } from '../lib/distributors';

export type DocsState<T> =
  { status: 'loading' } | { status: 'ready'; rows: T[] } | { status: 'error'; message: string };

type Stored<T> = { key: string; result: T };

type Options = {
  /** Most documents to read. */
  max: number;
  /** Newest first by this field. Needs a composite index with distributorId. */
  newestBy?: string;
  /** Only documents whose `type` field equals this (e.g. 'distributor_sale' invoices). */
  type?: string;
};

/**
 * Live documents of companies/{companyId}/{collectionName} that belong to one
 * distributor (distributorId == id). `parse` must be a stable function (declare
 * it at module level).
 */
export function useDistributorDocs<T>(
  companyId: string | null,
  collectionName: string,
  distributorId: string | null,
  parse: (id: string, data: DocumentData) => T,
  options: Options,
): DocsState<T> {
  const [stored, setStored] = useState<Stored<DocsState<T>> | null>(null);
  const { max, newestBy, type } = options;
  const key =
    companyId && distributorId
      ? `${companyId}/${collectionName}/${distributorId}/${type ?? ''}/${newestBy ?? ''}/${max}`
      : null;

  useEffect(() => {
    if (!companyId || !distributorId || !key) return;
    const constraints: QueryConstraint[] = [where('distributorId', '==', distributorId)];
    if (type) constraints.push(where('type', '==', type));
    if (newestBy) constraints.push(orderBy(newestBy, 'desc'));
    constraints.push(limit(max));
    return onSnapshot(
      query(collection(db, 'companies', companyId, collectionName), ...constraints),
      (snapshot) =>
        setStored({
          key,
          result: {
            status: 'ready',
            rows: snapshot.docs.map((item) => parse(item.id, item.data())),
          },
        }),
      (error) => setStored({ key, result: { status: 'error', message: error.message } }),
    );
  }, [companyId, collectionName, distributorId, parse, max, newestBy, type, key]);

  if (!key || stored?.key !== key) return { status: 'loading' };
  return stored.result;
}

export type OpenOrdersState =
  | { status: 'loading' }
  | { status: 'ready'; hasOpenOrders: boolean }
  | { status: 'error'; message: string };

/** Live check for at least one order of this distributor that is not in a closed status. */
export function useOpenOrders(
  companyId: string | null,
  distributorId: string | null,
): OpenOrdersState {
  const [stored, setStored] = useState<Stored<OpenOrdersState> | null>(null);
  const key = companyId && distributorId ? `${companyId}/${distributorId}` : null;

  useEffect(() => {
    if (!companyId || !distributorId || !key) return;
    return onSnapshot(
      query(
        collection(db, 'companies', companyId, 'orders'),
        where('distributorId', '==', distributorId),
        where('status', 'not-in', [...CLOSED_ORDER_STATUSES]),
        limit(1),
      ),
      (snapshot) => setStored({ key, result: { status: 'ready', hasOpenOrders: !snapshot.empty } }),
      (error) => setStored({ key, result: { status: 'error', message: error.message } }),
    );
  }, [companyId, distributorId, key]);

  if (!key || stored?.key !== key) return { status: 'loading' };
  return stored.result;
}
