import { useCallback } from 'react';
import {
  collection,
  documentId,
  getAggregateFromServer,
  getCountFromServer,
  getDocs,
  limit,
  query,
  sum,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { addDays } from '../lib/dates';
import {
  cashToday,
  chequesDue,
  returnsSummary,
  stockValueOf,
  type CashToday,
  type ChequesDue,
  type ReturnsSummary,
} from '../lib/distributorHome';
import { parseCashEntry } from '../lib/cashbook';
import { parseClaim, parseMarketReturn } from '../lib/marketReturns';
import { parsePayment } from '../lib/payments';
import { parseProduct } from '../lib/products';
import { parseStockBalance } from '../lib/productHistory';
import { useCachedLoad, type CachedLoad } from './useCachedLoad';

/**
 * The reads behind the distributor's home page that no other page already
 * makes. Each is a count or one scoped query with a limit, filtered to the
 * distributor's own id (the rules require it) with equality filters only, so
 * none needs a composite index. Results are cached for 30 seconds.
 */

const TTL_MS = 30_000;
const LIMIT = 200;

const company = (companyId: string, name: string) => collection(db, 'companies', companyId, name);

/** Day closings waiting for the distributor's approval. */
export function useClosingsPending(companyId: string, distributorId: string): CachedLoad<number> {
  const load = useCallback(async () => {
    const snapshot = await getCountFromServer(
      query(
        company(companyId, 'dayClosings'),
        where('distributorId', '==', distributorId),
        where('status', '==', 'submitted'),
      ),
    );
    return snapshot.data().count;
  }, [companyId, distributorId]);
  return useCachedLoad(`home/${companyId}/${distributorId}/closingsPending`, load, TTL_MS);
}

/** Shop cheques in hand that are dated today or tomorrow. */
export function useChequesDue(
  companyId: string,
  distributorId: string,
  today: string,
): CachedLoad<ChequesDue> {
  const load = useCallback(async () => {
    const snapshot = await getDocs(
      query(
        company(companyId, 'payments'),
        where('distributorId', '==', distributorId),
        where('method', '==', 'cheque'),
        where('status', '==', 'received'),
        where('chequeDate', 'in', [today, addDays(today, 1)]),
        limit(LIMIT),
      ),
    );
    return chequesDue(
      snapshot.docs.map((item) => parsePayment(item.id, item.data())),
      today,
    );
  }, [companyId, distributorId, today]);
  return useCachedLoad(`home/${companyId}/${distributorId}/chequesDue/${today}`, load, TTL_MS);
}

/** Promises to pay that passed without the balance falling. */
export function useBrokenPromises(companyId: string, distributorId: string): CachedLoad<number> {
  const load = useCallback(async () => {
    const snapshot = await getCountFromServer(
      query(
        company(companyId, 'followUps'),
        where('distributorId', '==', distributorId),
        where('status', '==', 'broken'),
      ),
    );
    return snapshot.data().count;
  }, [companyId, distributorId]);
  return useCachedLoad(`home/${companyId}/${distributorId}/brokenPromises`, load, TTL_MS);
}

const OPEN_RETURN_STATUSES = ['collected', 'received', 'inspected', 'claimed'];

/** Open claims and the value of goods still in the returns area. */
export function useReturnsSummary(
  companyId: string,
  distributorId: string,
): CachedLoad<ReturnsSummary> {
  const load = useCallback(async () => {
    const [returns, claims] = await Promise.all([
      getDocs(
        query(
          company(companyId, 'marketReturns'),
          where('distributorId', '==', distributorId),
          where('status', 'in', OPEN_RETURN_STATUSES),
          limit(LIMIT),
        ),
      ),
      getDocs(
        query(
          company(companyId, 'marketClaims'),
          where('distributorId', '==', distributorId),
          where('status', '==', 'submitted'),
          limit(LIMIT),
        ),
      ),
    ]);
    return returnsSummary(
      returns.docs.map((item) => parseMarketReturn(item.id, item.data())),
      claims.docs.map((item) => parseClaim(item.id, item.data())),
    );
  }, [companyId, distributorId]);
  return useCachedLoad(`home/${companyId}/${distributorId}/returns`, load, TTL_MS);
}

/** Today's cash book entries on top of the opening cash. */
export function useCashToday(
  companyId: string,
  distributorId: string,
  today: string,
): CachedLoad<CashToday> {
  const load = useCallback(async () => {
    const [opening, entries] = await Promise.all([
      getAggregateFromServer(
        query(
          company(companyId, 'cashbook'),
          where('distributorId', '==', distributorId),
          where('date', '<', today),
        ),
        { total: sum('amount') },
      ),
      getDocs(
        query(
          company(companyId, 'cashbook'),
          where('distributorId', '==', distributorId),
          where('date', '==', today),
          limit(500),
        ),
      ),
    ]);
    return cashToday(
      opening.data().total,
      entries.docs.map((item) => parseCashEntry(item.id, item.data()).amount),
    );
  }, [companyId, distributorId, today]);
  return useCachedLoad(`home/${companyId}/${distributorId}/cash/${today}`, load, TTL_MS);
}

export type StockValue = { value: number; lines: number; truncated: boolean };

const STOCK_LIMIT = 1000;
const IN_LIMIT = 30;

/** Stock at cost across the distributor's own locations. */
export function useStockValue(companyId: string, distributorId: string): CachedLoad<StockValue> {
  const load = useCallback(async (): Promise<StockValue> => {
    const snapshot = await getDocs(
      query(
        company(companyId, 'stockBalances'),
        where('distributorId', '==', distributorId),
        limit(STOCK_LIMIT),
      ),
    );
    const balances = snapshot.docs
      .map((item) => parseStockBalance(item.id, item.data()))
      .filter((balance) => balance.qty > 0);
    const ids = [...new Set(balances.map((b) => b.productId))];
    const costs = new Map<string, number>();
    for (let start = 0; start < ids.length; start += IN_LIMIT) {
      const chunk = ids.slice(start, start + IN_LIMIT);
      const products = await getDocs(
        query(company(companyId, 'products'), where(documentId(), 'in', chunk)),
      );
      for (const item of products.docs) costs.set(item.id, parseProduct(item.id, item.data()).cost);
    }
    return {
      value: stockValueOf(balances, costs),
      lines: balances.length,
      truncated: snapshot.size >= STOCK_LIMIT,
    };
  }, [companyId, distributorId]);
  return useCachedLoad(`home/${companyId}/${distributorId}/stockValue`, load, 60_000);
}
