import { useCallback, useMemo } from 'react';
import { collection } from 'firebase/firestore';
import { db } from '../firebase';
import { scopeKey, type Scope } from '../lib/scope';
import { parseVehicle, sortVehicles, type Vehicle } from '../lib/vehicles';
import { scopedQuery } from './scopedQuery';
import { useLiveQuery, type LiveList } from './useLive';

const parse = (id: string, data: unknown): Vehicle => parseVehicle(id, data);

/** Live vehicles of the company, or of the caller's distributor. */
export function useVehicles(companyId: string, scope: Scope | null): LiveList<Vehicle> {
  const key = scope ? `vehicles/${companyId}/${scopeKey(scope)}` : null;
  const createQuery = useCallback(
    () =>
      scopedQuery(
        collection(db, 'companies', companyId, 'vehicles'),
        scope ?? { kind: 'distributor', distributorId: '' },
      ),
    [companyId, scope],
  );
  const live = useLiveQuery<Vehicle>(key, createQuery, parse);
  return useMemo<LiveList<Vehicle>>(
    () => (live.status === 'ready' ? { status: 'ready', rows: sortVehicles(live.rows) } : live),
    [live],
  );
}
