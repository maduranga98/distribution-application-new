import { useCallback, useMemo } from 'react';
import { collection } from 'firebase/firestore';
import { db } from '../firebase';
import { storeStock } from '../lib/grn';
import { availabilityByProduct, type Availability } from '../lib/orders';
import { isRecord, readInt, readText } from '../lib/readers';
import { useLiveQuery } from './useLive';
import { useStockBalances } from './useStock';

type ReservedTotal = { storeId: string; productId: string; qty: number };

function parseReservedTotal(_id: string, raw: unknown): ReservedTotal {
  const data = isRecord(raw) ? raw : {};
  return {
    storeId: readText(data, 'storeId'),
    productId: readText(data, 'productId'),
    qty: readInt(data, 'qty'),
  };
}

export type AvailabilityState = {
  loading: boolean;
  error: string | null;
  /** On hand, reserved and available per product id for the chosen store. */
  byProduct: ReadonlyMap<string, Availability>;
};

const NONE: ReadonlyMap<string, Availability> = new Map();

/**
 * Stock on hand, stock held for accepted orders, and what is left, for one
 * store. For owner, manager and store only: a distributor cannot read the
 * company's stock, so pass `enabled = false` (nothing is read then).
 */
export function useAvailability(
  companyId: string | null,
  storeId: string,
  enabled: boolean,
): AvailabilityState {
  const active = enabled ? companyId : null;
  const balances = useStockBalances(active, null);
  const createQuery = useCallback(
    () => collection(db, 'companies', companyId ?? '', 'reservedTotals'),
    [companyId],
  );
  const totals = useLiveQuery(
    active ? `${active}/reservedTotals` : null,
    createQuery,
    parseReservedTotal,
  );

  return useMemo(() => {
    if (!enabled || storeId === '') return { loading: false, error: null, byProduct: NONE };
    if (balances.status === 'error')
      return { loading: false, error: balances.message, byProduct: NONE };
    if (totals.status === 'error')
      return { loading: false, error: totals.message, byProduct: NONE };
    if (balances.status === 'loading' || totals.status === 'loading') {
      return { loading: true, error: null, byProduct: NONE };
    }
    const reserved = new Map(
      totals.rows.filter((row) => row.storeId === storeId).map((row) => [row.productId, row.qty]),
    );
    return {
      loading: false,
      error: null,
      byProduct: availabilityByProduct(storeStock(balances.rows, storeId), reserved),
    };
  }, [enabled, storeId, balances, totals]);
}
