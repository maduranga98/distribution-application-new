import { useCallback } from 'react';
import { collection, doc, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import {
  parseClosing,
  parseLoadingRef,
  parseShortage,
  type Closing,
  type LoadingRef,
  type RepShortage,
} from '../lib/closings';
import { scopeDistributorId, scopeKey, type Scope } from '../lib/scope';
import { scopedQuery } from './scopedQuery';
import { useLiveDoc, useLiveQuery, type LiveDoc, type LiveList } from './useLive';

/** Most closings and shortages read for a list, newest first. */
export const CLOSINGS_LIMIT = 500;

const parseClosingDoc = (id: string, data: unknown): Closing => parseClosing(id, data);
const parseShortageDoc = (id: string, data: unknown): RepShortage => parseShortage(id, data);
const parseLoadingDoc = (id: string, data: unknown): LoadingRef => parseLoadingRef(id, data);

const NO_SCOPE: Scope = { kind: 'distributor', distributorId: '' };

/**
 * Day closings, newest day first. A distributor's query is filtered to its own id
 * (the rules refuse any other). Needs the composite index on dayClosings
 * (distributorId, date desc) in firestore.indexes.json.
 */
export function useClosings(companyId: string | null, scope: Scope | null): LiveList<Closing> {
  const createQuery = useCallback(
    () =>
      query(
        scopedQuery(collection(db, 'companies', companyId ?? '', 'dayClosings'), scope ?? NO_SCOPE),
        orderBy('date', 'desc'),
        limit(CLOSINGS_LIMIT),
      ),
    [companyId, scope],
  );
  return useLiveQuery(
    companyId && scope ? `closings/${companyId}/${scopeKey(scope)}` : null,
    createQuery,
    parseClosingDoc,
  );
}

/** One closing, live, so its figures appear when the trigger has written them. */
export function useClosing(companyId: string | null, id: string | null): LiveDoc<Closing> {
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'dayClosings', id ?? ''),
    [companyId, id],
  );
  return useLiveDoc(
    companyId && id ? `closing/${companyId}/${id}` : null,
    createRef,
    parseClosingDoc,
  );
}

/**
 * Rep shortages, newest first. Needs the composite index on repShortages
 * (distributorId, createdAt desc).
 */
export function useRepShortages(
  companyId: string | null,
  scope: Scope | null,
): LiveList<RepShortage> {
  const createQuery = useCallback(
    () =>
      query(
        scopedQuery(
          collection(db, 'companies', companyId ?? '', 'repShortages'),
          scope ?? NO_SCOPE,
        ),
        orderBy('createdAt', 'desc'),
        limit(CLOSINGS_LIMIT),
      ),
    [companyId, scope],
  );
  return useLiveQuery(
    companyId && scope ? `repShortages/${companyId}/${scopeKey(scope)}` : null,
    createQuery,
    parseShortageDoc,
  );
}

/**
 * The loading sheets of one day (the vehicles that went out). Equality filters
 * only, so no composite index is needed.
 */
export function useLoadingsOn(
  companyId: string | null,
  scope: Scope | null,
  date: string,
): LiveList<LoadingRef> {
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'loadings');
    const distributorId = scopeDistributorId(scope ?? NO_SCOPE);
    return distributorId === null
      ? query(ref, where('date', '==', date))
      : query(ref, where('distributorId', '==', distributorId), where('date', '==', date));
  }, [companyId, scope, date]);
  return useLiveQuery(
    companyId && scope ? `loadings/${companyId}/${scopeKey(scope)}/${date}` : null,
    createQuery,
    parseLoadingDoc,
  );
}
