import { useCallback } from 'react';
import {
  collection,
  doc,
  getAggregateFromServer,
  orderBy,
  query,
  sum,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  parseCashEntry,
  parseDayClose,
  parseExpense,
  type CashEntry,
  type DayClose,
  type Expense,
} from '../lib/cashbook';
import { scopeKey, type Scope } from '../lib/scope';
import { scopedQuery } from './scopedQuery';
import { useLiveDoc, useLiveQuery, type LiveDoc, type LiveList } from './useLive';
import { useLoad, type Loaded } from './useLoad';

const parseEntryDoc = (id: string, data: unknown): CashEntry => parseCashEntry(id, data);
const parseExpenseDoc = (id: string, data: unknown): Expense => parseExpense(id, data);
const parseCloseDoc = (id: string, data: unknown): DayClose => parseDayClose(id, data);

/**
 * Cash book entries of one month (start and end are YYYY-MM-DD, inclusive), live.
 * A month is a few hundred entries at most. Needs the composite index on cashbook
 * (distributorId, date).
 */
export function useCashbookMonth(
  companyId: string | null,
  scope: Scope | null,
  start: string,
  end: string,
): LiveList<CashEntry> {
  const createQuery = useCallback(
    () =>
      query(
        scopedQuery(collection(db, 'companies', companyId ?? '', 'cashbook'), scope ?? NONE),
        where('date', '>=', start),
        where('date', '<=', end),
        orderBy('date', 'asc'),
      ),
    [companyId, scope, start, end],
  );
  return useLiveQuery(
    companyId && scope ? `cashbook/${companyId}/${scopeKey(scope)}/${start}` : null,
    createQuery,
    parseEntryDoc,
  );
}

const NONE: Scope = { kind: 'distributor', distributorId: '' };

/**
 * The cash in the book before a date: the sum of every earlier entry, worked out
 * by the server so the whole history is never downloaded. Read once per date.
 */
export function useOpeningCash(
  companyId: string | null,
  scope: Scope | null,
  before: string,
): { state: Loaded<number>; reload: () => void } {
  const load = useCallback(async () => {
    const snapshot = await getAggregateFromServer(
      query(
        scopedQuery(collection(db, 'companies', companyId ?? '', 'cashbook'), scope ?? NONE),
        where('date', '<', before),
      ),
      { total: sum('amount') },
    );
    return snapshot.data().total;
  }, [companyId, scope, before]);
  return useLoad(
    companyId && scope ? `cashOpening/${companyId}/${scopeKey(scope)}/${before}` : null,
    load,
  );
}

/** Expenses of one month, live. Needs the composite index on expenses (distributorId, date). */
export function useExpensesMonth(
  companyId: string | null,
  scope: Scope | null,
  start: string,
  end: string,
): LiveList<Expense> {
  const createQuery = useCallback(
    () =>
      query(
        scopedQuery(collection(db, 'companies', companyId ?? '', 'expenses'), scope ?? NONE),
        where('date', '>=', start),
        where('date', '<=', end),
        orderBy('date', 'desc'),
      ),
    [companyId, scope, start, end],
  );
  return useLiveQuery(
    companyId && scope ? `expenses/${companyId}/${scopeKey(scope)}/${start}` : null,
    createQuery,
    parseExpenseDoc,
  );
}

/** The cash count recorded for a distributor's day, live (missing until the day is closed). */
export function useDayClose(
  companyId: string | null,
  distributorId: string | null,
  date: string,
): LiveDoc<DayClose> {
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'dayCashCloses', `${distributorId ?? ''}_${date}`),
    [companyId, distributorId, date],
  );
  return useLiveDoc(
    companyId && distributorId ? `dayCashClose/${companyId}/${distributorId}/${date}` : null,
    createRef,
    parseCloseDoc,
  );
}
