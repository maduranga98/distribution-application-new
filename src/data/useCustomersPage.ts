import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  startAfter,
  where,
  type DocumentData,
  type Query,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '../firebase';
import { parseCustomer, type Customer } from '../lib/customers';
import { scopeKey, type Scope } from '../lib/scope';
import { scopedQuery } from './scopedQuery';

export type CustomerFilters = {
  routeId: string;
  repId: string;
  status: 'all' | 'active' | 'inactive';
};

export const NO_FILTERS: CustomerFilters = { routeId: '', repId: '', status: 'all' };

export const PAGE_SIZES = [50, 100, 200] as const;

/** The query constraints that narrow the list. Each one is an equality, ordered by name. */
function filterConstraints(filters: CustomerFilters): QueryConstraint[] {
  const constraints: QueryConstraint[] = [];
  if (filters.routeId !== '') constraints.push(where('routeId', '==', filters.routeId));
  if (filters.repId !== '') constraints.push(where('repId', '==', filters.repId));
  if (filters.status !== 'all')
    constraints.push(where('active', '==', filters.status === 'active'));
  return constraints;
}

/**
 * The customers query for a scope and filters, ordered by name: a distributor's
 * query always carries where('distributorId', '==', claim), as the rules need.
 */
export function customersQuery(
  companyId: string,
  scope: Scope,
  filters: CustomerFilters,
): Query<DocumentData> {
  return query(
    scopedQuery(collection(db, 'companies', companyId, 'customers'), scope),
    ...filterConstraints(filters),
    orderBy('nameLower'),
  );
}

export type CustomersPageState =
  | { status: 'loading' }
  | { status: 'ready'; rows: Customer[] }
  | { status: 'error'; message: string };

type Loaded = {
  key: string;
  rows: Customer[];
  hasNext: boolean;
  /** The last document shown; the next page starts after it. */
  last: QueryDocumentSnapshot<DocumentData> | null;
  error: string | null;
};

type Position = {
  key: string;
  pageIndex: number;
  /** cursors[i] is the document page i starts after (null for the first page). */
  cursors: (QueryDocumentSnapshot<DocumentData> | null)[];
};

export type CustomersPage = {
  state: CustomersPageState;
  pageIndex: number;
  hasNext: boolean;
  next: () => void;
  previous: () => void;
};

/**
 * One page of customers at a time, ordered by name, with cursor-based paging
 * (startAfter the last document of the previous page). It reads pageSize + 1
 * documents to know whether another page exists, and stays live: edits show up
 * without leaving the page. Changing the scope, filters or page size returns to
 * the first page. A null scope (a claim is missing) queries nothing.
 */
export function useCustomersPage(params: {
  companyId: string;
  scope: Scope | null;
  filters: CustomerFilters;
  pageSize: number;
}): CustomersPage {
  const { companyId, scope, pageSize } = params;
  const { routeId, repId, status } = params.filters;
  const listKey = scope
    ? [companyId, scopeKey(scope), routeId, repId, status, pageSize].join('|')
    : null;

  const [position, setPosition] = useState<Position | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  // Moving to another list (new scope, filters or size) starts again at page one.
  const current = useMemo<Position | null>(
    () =>
      listKey === null
        ? null
        : position?.key === listKey
          ? position
          : { key: listKey, pageIndex: 0, cursors: [null] },
    [listKey, position],
  );
  const pageIndex = current?.pageIndex ?? 0;
  const cursor = current?.cursors[pageIndex] ?? null;
  const fetchKey = listKey === null ? null : `${listKey}#${pageIndex}`;

  const buildQuery = useCallback(() => {
    const base = customersQuery(companyId, scope ?? { kind: 'distributor', distributorId: '' }, {
      routeId,
      repId,
      status,
    });
    return cursor
      ? query(base, startAfter(cursor), limit(pageSize + 1))
      : query(base, limit(pageSize + 1));
  }, [companyId, scope, routeId, repId, status, pageSize, cursor]);

  useEffect(() => {
    if (fetchKey === null) return;
    return onSnapshot(
      buildQuery(),
      (snapshot) => {
        const shown = snapshot.docs.slice(0, pageSize);
        setLoaded({
          key: fetchKey,
          rows: shown.map((item) => parseCustomer(item.id, item.data())),
          hasNext: snapshot.docs.length > pageSize,
          last: shown[shown.length - 1] ?? null,
          error: null,
        });
      },
      (error) =>
        setLoaded({ key: fetchKey, rows: [], hasNext: false, last: null, error: error.message }),
    );
  }, [fetchKey, buildQuery, pageSize]);

  const ready = fetchKey !== null && loaded?.key === fetchKey ? loaded : null;

  const next = useCallback(() => {
    if (!current || !ready || !ready.hasNext || !ready.last) return;
    const cursors = current.cursors.slice(0, current.pageIndex + 1);
    cursors.push(ready.last);
    setPosition({ key: current.key, pageIndex: current.pageIndex + 1, cursors });
  }, [current, ready]);

  const previous = useCallback(() => {
    if (!current || current.pageIndex === 0) return;
    setPosition({ ...current, pageIndex: current.pageIndex - 1 });
  }, [current]);

  const state = useMemo<CustomersPageState>(() => {
    if (!ready) return { status: 'loading' };
    if (ready.error !== null) return { status: 'error', message: ready.error };
    return { status: 'ready', rows: ready.rows };
  }, [ready]);

  return { state, pageIndex, hasNext: ready?.hasNext ?? false, next, previous };
}
