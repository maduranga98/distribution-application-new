import { useCallback, useMemo } from 'react';
import { collection } from 'firebase/firestore';
import { db } from '../firebase';
import { parseRoute, sortRoutes, type Route } from '../lib/routes';
import { scopeKey, type Scope } from '../lib/scope';
import { scopedQuery } from './scopedQuery';
import { useLiveQuery, type LiveList } from './useLive';

const parse = (id: string, data: unknown): Route => parseRoute(id, data);

/** Live routes of the company, or of the caller's distributor. */
export function useRoutes(companyId: string, scope: Scope | null): LiveList<Route> {
  const key = scope ? `routes/${companyId}/${scopeKey(scope)}` : null;
  const createQuery = useCallback(
    () =>
      scopedQuery(
        collection(db, 'companies', companyId, 'routes'),
        scope ?? { kind: 'distributor', distributorId: '' },
      ),
    [companyId, scope],
  );
  const live = useLiveQuery<Route>(key, createQuery, parse);
  return useMemo<LiveList<Route>>(
    () => (live.status === 'ready' ? { status: 'ready', rows: sortRoutes(live.rows) } : live),
    [live],
  );
}
