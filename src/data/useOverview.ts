import { useCallback } from 'react';
import {
  collection,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  where,
  type QueryConstraint,
} from 'firebase/firestore';
import { db } from '../firebase';
import { parseBill, type Bill } from '../lib/bills';
import { ORDER_STATUSES, parseOrder, type Order, type OrderStatus } from '../lib/orders';
import { parseStockBalance } from '../lib/productHistory';
import { SELF_DISTRIBUTOR_ID } from './constants';
import { distributorNames, productNames, storeNames } from './names';
import { useCachedLoad, type CachedLoad } from './useCachedLoad';

/**
 * The indexed reads behind the overview that the day totals do not cover:
 * counts of orders and GRNs, low stock, overdue bills. Each is a count or a
 * small, limited query on an index, never a scan of a whole collection.
 */

const SHORT_TTL_MS = 30_000;

function scopeFilter(distributorId: string | null): QueryConstraint[] {
  return distributorId === null ? [] : [where('distributorId', '==', distributorId)];
}

// ------------------------------------------------------------------- orders

export type OrderCounts = Record<OrderStatus, number>;

export async function loadOrderCounts(
  companyId: string,
  distributorId: string | null,
): Promise<OrderCounts> {
  const ref = collection(db, 'companies', companyId, 'orders');
  const counts = await Promise.all(
    ORDER_STATUSES.map(async (status) => {
      const snapshot = await getCountFromServer(
        query(ref, where('status', '==', status), ...scopeFilter(distributorId)),
      );
      return [status, snapshot.data().count] as const;
    }),
  );
  return Object.fromEntries(counts) as OrderCounts;
}

/** How many orders are in each status. */
export function useOrderCounts(
  companyId: string,
  distributorId: string | null,
  enabled: boolean,
): CachedLoad<OrderCounts> {
  const load = useCallback(
    () => loadOrderCounts(companyId, distributorId),
    [companyId, distributorId],
  );
  return useCachedLoad(
    enabled ? `overview/${companyId}/orders/${distributorId ?? 'all'}` : null,
    load,
    SHORT_TTL_MS,
  );
}

/** The orders the store has to set, oldest first. */
export function useOrdersToSet(companyId: string, enabled: boolean): CachedLoad<Order[]> {
  const load = useCallback(async () => {
    const snapshot = await getDocs(
      query(
        collection(db, 'companies', companyId, 'orders'),
        where('status', '==', 'sent_to_store'),
        orderBy('createdAt', 'asc'),
        limit(10),
      ),
    );
    return snapshot.docs.map((item) => parseOrder(item.id, item.data()));
  }, [companyId]);
  return useCachedLoad(enabled ? `overview/${companyId}/toSet` : null, load, SHORT_TTL_MS);
}

// --------------------------------------------------------------------- GRNs

export type GrnCounts = { draft: number; sent: number };

/** Draft GRNs and GRNs sent and waiting for the distributor to receive them. */
export function useGrnCounts(companyId: string, enabled: boolean): CachedLoad<GrnCounts> {
  const load = useCallback(async (): Promise<GrnCounts> => {
    const ref = collection(db, 'companies', companyId, 'grns');
    const [draft, sent] = await Promise.all(
      (['draft', 'sent'] as const).map((status) =>
        getCountFromServer(query(ref, where('status', '==', status))),
      ),
    );
    return { draft: draft?.data().count ?? 0, sent: sent?.data().count ?? 0 };
  }, [companyId]);
  return useCachedLoad(enabled ? `overview/${companyId}/grns` : null, load, SHORT_TTL_MS);
}

// ---------------------------------------------------------------- low stock

/** Most low-stock lines shown. */
export const LOW_STOCK_LIMIT = 50;

export type LowStockRow = {
  id: string;
  productId: string;
  productName: string;
  productCode: string;
  locationType: string;
  locationName: string;
  qty: number;
};

export async function loadLowStock(
  companyId: string,
  distributorId: string | null,
  threshold: number,
  storesOnly = false,
): Promise<LowStockRow[]> {
  const snapshot = await getDocs(
    query(
      collection(db, 'companies', companyId, 'stockBalances'),
      ...scopeFilter(distributorId),
      where('locationType', 'in', storesOnly ? ['store'] : ['store', 'distributor']),
      where('qty', '<=', threshold),
      orderBy('qty', 'asc'),
      limit(LOW_STOCK_LIMIT),
    ),
  );
  const balances = snapshot.docs.map((item) => parseStockBalance(item.id, item.data()));
  const [products, stores, distributors] = await Promise.all([
    productNames(
      companyId,
      balances.map((row) => row.productId),
    ),
    balances.some((row) => row.locationType === 'store') ? storeNames(companyId) : null,
    balances.some((row) => row.locationType === 'distributor')
      ? distributorNames(
          companyId,
          distributorId === null ? { kind: 'company' } : { kind: 'distributor', distributorId },
        )
      : null,
  ]);
  return balances.map((row) => {
    const product = products.get(row.productId);
    const place =
      row.locationType === 'store'
        ? stores?.get(row.locationId)
        : distributors?.get(row.locationId);
    return {
      id: row.id,
      productId: row.productId,
      productName: product?.name ?? row.productId,
      productCode: product?.code ?? '',
      locationType: row.locationType,
      locationName: place ?? (row.locationId === SELF_DISTRIBUTOR_ID ? '' : row.locationId),
      qty: row.qty,
    };
  });
}

/**
 * Store and distributor stock at or below the low-stock threshold, emptiest
 * first. `storesOnly` leaves distributor stock out, for a company with distributors.
 */
export function useLowStock(
  companyId: string,
  distributorId: string | null,
  threshold: number,
  enabled: boolean,
  storesOnly = false,
): CachedLoad<LowStockRow[]> {
  const load = useCallback(
    () => loadLowStock(companyId, distributorId, threshold, storesOnly),
    [companyId, distributorId, threshold, storesOnly],
  );
  const places = storesOnly ? 'stores' : (distributorId ?? 'all');
  return useCachedLoad(
    enabled ? `overview/${companyId}/lowStock/${places}/${threshold}` : null,
    load,
    SHORT_TTL_MS,
  );
}

// ------------------------------------------------------------ overdue bills

/** Most overdue bills read; a company with more shows "at least". */
export const OVERDUE_LIMIT = 500;

export type OverdueBills = { count: number; value: number; truncated: boolean };

export async function loadOverdueBills(
  companyId: string,
  distributorId: string | null,
  today: string,
): Promise<OverdueBills> {
  const snapshot = await getDocs(
    query(
      collection(db, 'companies', companyId, 'invoices'),
      ...scopeFilter(distributorId),
      where('type', '==', 'distributor_sale'),
      where('status', 'in', ['issued', 'part_paid']),
      where('dueDate', '<', today),
      orderBy('dueDate', 'asc'),
      limit(OVERDUE_LIMIT),
    ),
  );
  const bills: Bill[] = snapshot.docs.map((item) => parseBill(item.id, item.data()));
  const value = bills.reduce(
    (sum, bill) => sum + Math.max(0, bill.totals.total - bill.paidAmount),
    0,
  );
  return { count: bills.length, value, truncated: bills.length >= OVERDUE_LIMIT };
}

/** Company bills past their due date and still owing. */
export function useOverdueBills(
  companyId: string,
  distributorId: string | null,
  today: string,
  enabled: boolean,
): CachedLoad<OverdueBills> {
  const load = useCallback(
    () => loadOverdueBills(companyId, distributorId, today),
    [companyId, distributorId, today],
  );
  return useCachedLoad(
    enabled ? `overview/${companyId}/overdue/${distributorId ?? 'all'}/${today}` : null,
    load,
    SHORT_TTL_MS,
  );
}
