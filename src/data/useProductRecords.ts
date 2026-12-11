import { useCallback } from 'react';
import { collection, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { parseCatalogItem, type CatalogItem } from '../lib/catalog';
import {
  parsePriceHistory,
  parseStockBalance,
  parseStockMovement,
  type PriceHistoryEntry,
  type StockBalance,
  type StockMovement,
} from '../lib/productHistory';
import { useLiveQuery, type LiveList } from './useLive';

/** Most history entries and movements read for a page. */
export const RECORDS_LIMIT = 200;

/** Price history of a product or a price list, newest first. */
export function usePriceHistory(
  companyId: string | null,
  parent: 'products' | 'priceLists',
  parentId: string | null,
): LiveList<PriceHistoryEntry> {
  const createQuery = useCallback(
    () =>
      query(
        collection(db, 'companies', companyId ?? '', parent, parentId ?? '', 'priceHistory'),
        orderBy('at', 'desc'),
        limit(RECORDS_LIMIT),
      ),
    [companyId, parent, parentId],
  );
  return useLiveQuery(
    companyId && parentId ? `${companyId}/${parent}/${parentId}/priceHistory` : null,
    createQuery,
    parsePriceHistory,
  );
}

/** Stock balances of a product, one per location. Written by Cloud Functions. */
export function useProductStock(
  companyId: string | null,
  productId: string | null,
): LiveList<StockBalance> {
  const createQuery = useCallback(
    () =>
      query(
        collection(db, 'companies', companyId ?? '', 'stockBalances'),
        where('productId', '==', productId ?? ''),
      ),
    [companyId, productId],
  );
  return useLiveQuery(
    companyId && productId ? `${companyId}/stockBalances/${productId}` : null,
    createQuery,
    parseStockBalance,
  );
}

/** The most recent stock movements of a product, newest first. Written by Cloud Functions. */
export function useProductMovements(
  companyId: string | null,
  productId: string | null,
): LiveList<StockMovement> {
  const createQuery = useCallback(
    () =>
      query(
        collection(db, 'companies', companyId ?? '', 'stockMovements'),
        where('productId', '==', productId ?? ''),
        orderBy('createdAt', 'desc'),
        limit(RECORDS_LIMIT),
      ),
    [companyId, productId],
  );
  return useLiveQuery(
    companyId && productId ? `${companyId}/stockMovements/${productId}` : null,
    createQuery,
    parseStockMovement,
  );
}

/** Stores, for naming stock locations. */
export function useStores(companyId: string | null): LiveList<CatalogItem> {
  const createQuery = useCallback(
    () => collection(db, 'companies', companyId ?? '', 'stores'),
    [companyId],
  );
  return useLiveQuery(companyId ? `${companyId}/stores` : null, createQuery, parseCatalogItem);
}
