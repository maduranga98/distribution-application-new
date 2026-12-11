import { useCallback, useMemo } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { parseRouteCustomer, sortRouteCustomers, type RouteCustomer } from '../lib/routes';
import { scopeKey, type Scope } from '../lib/scope';
import { scopedQuery } from './scopedQuery';
import { useLiveQuery, type LiveList } from './useLive';

const parse = (id: string, data: unknown): RouteCustomer => parseRouteCustomer(id, data);

/** Live customers on a route, in route order. Scoped like every distributor query. */
export function useRouteCustomers(
  companyId: string,
  scope: Scope | null,
  routeId: string | null,
): LiveList<RouteCustomer> {
  const key = scope && routeId ? `routeCustomers/${companyId}/${scopeKey(scope)}/${routeId}` : null;
  const createQuery = useCallback(
    () =>
      query(
        scopedQuery(
          collection(db, 'companies', companyId, 'customers'),
          scope ?? { kind: 'distributor', distributorId: '' },
        ),
        where('routeId', '==', routeId ?? ''),
      ),
    [companyId, scope, routeId],
  );
  const live = useLiveQuery<RouteCustomer>(key, createQuery, parse);
  return useMemo<LiveList<RouteCustomer>>(
    () =>
      live.status === 'ready' ? { status: 'ready', rows: sortRouteCustomers(live.rows) } : live,
    [live],
  );
}
