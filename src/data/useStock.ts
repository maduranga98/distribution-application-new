import { useCallback, useMemo } from 'react';
import {
  Timestamp,
  collection,
  limit,
  orderBy,
  query,
  where,
  type QueryConstraint,
} from 'firebase/firestore';
import { db } from '../firebase';
import { LOSS_TYPES, dateBounds } from '../lib/stock';
import {
  parseStockBalance,
  parseStockMovement,
  type StockBalance,
  type StockMovement,
} from '../lib/productHistory';
import { isRecord, readBool, readText } from '../lib/readers';
import { useVisibleDistributors } from './useDistributors';
import { useLiveQuery, type LiveList } from './useLive';
import { useStoreList } from './useStores';
import { NO_LOCATION_NAMES, type LocationNames } from '../lib/stockLocations';

/** Most movements read for the history page. */
export const MOVEMENTS_LIMIT = 1000;

/**
 * Stock balances. Owner, manager and store read every balance; a distributor
 * must pass its own id, because the rules only allow a query filtered to it.
 */
export function useStockBalances(
  companyId: string | null,
  distributorId: string | null,
): LiveList<StockBalance> {
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'stockBalances');
    return distributorId ? query(ref, where('distributorId', '==', distributorId)) : ref;
  }, [companyId, distributorId]);
  return useLiveQuery(
    companyId ? `${companyId}/stockBalances/${distributorId ?? 'all'}` : null,
    createQuery,
    parseStockBalance,
  );
}

export type MovementQuery = {
  /** Set for a distributor, which may only read its own movements. */
  distributorId: string | null;
  productId: string;
  /** Inclusive YYYY-MM-DD (Asia/Colombo); empty for open. */
  from: string;
  to: string;
  /** Only 'damage' and 'write-off' movements: the damaged and expired register. */
  registerOnly?: boolean;
};

/** The newest movements first, narrowed by distributor, product, type and date on the server. */
export function useStockMovements(
  companyId: string | null,
  params: MovementQuery,
): LiveList<StockMovement> {
  const { distributorId, productId, from, to, registerOnly = false } = params;
  const createQuery = useCallback(() => {
    const { start, end } = dateBounds(from, to);
    const constraints: QueryConstraint[] = [];
    if (distributorId) constraints.push(where('distributorId', '==', distributorId));
    if (productId) constraints.push(where('productId', '==', productId));
    if (registerOnly) constraints.push(where('type', 'in', [...LOSS_TYPES]));
    if (start) constraints.push(where('createdAt', '>=', Timestamp.fromDate(start)));
    if (end) constraints.push(where('createdAt', '<=', Timestamp.fromDate(end)));
    return query(
      collection(db, 'companies', companyId ?? '', 'stockMovements'),
      ...constraints,
      orderBy('createdAt', 'desc'),
      limit(MOVEMENTS_LIMIT),
    );
  }, [companyId, distributorId, productId, from, to, registerOnly]);
  return useLiveQuery(
    companyId
      ? `${companyId}/stockMovements/${distributorId ?? 'all'}/${productId}/${from}/${to}/${registerOnly ? 'loss' : 'any'}`
      : null,
    createQuery,
    parseStockMovement,
  );
}

export type StockError = {
  id: string;
  reason: string;
  message: string;
  location: string;
  status: string;
};

function parseStockError(id: string, raw: unknown): StockError {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    reason: readText(data, 'reason'),
    message: readText(data, 'message'),
    location: readText(data, 'location'),
    status: readText(data, 'status'),
  };
}

/**
 * Movements the stock function refused (negative stock, invalid data); the id
 * of each is the id of the movement. Owner, manager and store read all of them;
 * a distributor passes its own id and reads those that name it. Pass a null
 * company for any other role.
 */
export function useStockErrors(
  companyId: string | null,
  distributorId: string | null = null,
): LiveList<StockError> {
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'stockErrors');
    return distributorId ? query(ref, where('distributorId', '==', distributorId)) : ref;
  }, [companyId, distributorId]);
  return useLiveQuery(
    companyId ? `${companyId}/stockErrors/${distributorId ?? 'all'}` : null,
    createQuery,
    parseStockError,
  );
}

/** Movements of type 'opening', to stop the same opening stock being posted twice. */
export function useOpeningMovements(companyId: string | null): LiveList<StockMovement> {
  const createQuery = useCallback(
    () =>
      query(
        collection(db, 'companies', companyId ?? '', 'stockMovements'),
        where('type', '==', 'opening'),
      ),
    [companyId],
  );
  return useLiveQuery(
    companyId ? `${companyId}/stockMovements/opening` : null,
    createQuery,
    parseStockMovement,
  );
}

export type Vehicle = {
  id: string;
  name: string;
  distributorId: string;
  active: boolean;
};

function parseVehicle(id: string, raw: unknown): Vehicle {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    name:
      readText(data, 'registrationNo') ||
      readText(data, 'number') ||
      readText(data, 'plate') ||
      readText(data, 'name'),
    distributorId: readText(data, 'distributorId'),
    active: readBool(data, 'active', true),
  };
}

/** Vehicles the signed-in role may read (all for staff and store, its own for a distributor). */
export function useVehicles(
  companyId: string | null,
  distributorId: string | null,
): LiveList<Vehicle> {
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'vehicles');
    return distributorId ? query(ref, where('distributorId', '==', distributorId)) : ref;
  }, [companyId, distributorId]);
  return useLiveQuery(
    companyId ? `${companyId}/vehicles/${distributorId ?? 'all'}` : null,
    createQuery,
    parseVehicle,
  );
}

export type StockLocationInfo = {
  names: LocationNames;
  /** Vehicle id -> the distributor it belongs to. */
  vehicleDistributors: ReadonlyMap<string, string>;
  loading: boolean;
};

/** Names of stores, distributors and vehicles, for labelling and choosing stock locations. */
export function useStockLocationInfo(
  companyId: string | null,
  distributorId: string | null,
): StockLocationInfo {
  const stores = useStoreList(companyId);
  const distributors = useVisibleDistributors(companyId, distributorId);
  const vehicles = useVehicles(companyId, distributorId);

  return useMemo(() => {
    const loading =
      stores.status === 'loading' ||
      distributors.status === 'loading' ||
      vehicles.status === 'loading';
    if (stores.status !== 'ready' && distributors.status !== 'ready') {
      return { names: NO_LOCATION_NAMES, vehicleDistributors: new Map(), loading };
    }
    const names: LocationNames = {
      stores: new Map(stores.status === 'ready' ? stores.rows.map((s) => [s.id, s.name]) : []),
      distributors: new Map(
        distributors.status === 'ready' ? distributors.distributors.map((d) => [d.id, d.name]) : [],
      ),
      vehicles: new Map(
        vehicles.status === 'ready' ? vehicles.rows.map((v) => [v.id, v.name || v.id]) : [],
      ),
    };
    return {
      names,
      vehicleDistributors: new Map(
        vehicles.status === 'ready' ? vehicles.rows.map((v) => [v.id, v.distributorId]) : [],
      ),
      loading,
    };
  }, [stores, distributors, vehicles]);
}
