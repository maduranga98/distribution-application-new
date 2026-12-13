import { useCallback } from 'react';
import { collection, doc, getDoc, limit, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import {
  parseClaim,
  parseMarketReturn,
  type MarketClaim,
  type MarketReturn,
} from '../lib/marketReturns';
import { scopeKey, type Scope } from '../lib/scope';
import { scopedQuery } from './scopedQuery';
import { useLiveDoc, useLiveQuery, type LiveDoc, type LiveList } from './useLive';
import { useLoad, type Loaded } from './useLoad';

/** Most returns and claims read for a list, newest first. */
export const MARKET_RETURNS_LIMIT = 500;

const NO_SCOPE: Scope = { kind: 'distributor', distributorId: '' };

const parseReturnDoc = (id: string, data: unknown): MarketReturn => parseMarketReturn(id, data);
const parseClaimDoc = (id: string, data: unknown): MarketClaim => parseClaim(id, data);

/**
 * Market returns, newest day first. A distributor's query is filtered to its own
 * id. Needs the composite index on marketReturns (distributorId, date desc).
 */
export function useMarketReturns(
  companyId: string | null,
  scope: Scope | null,
): LiveList<MarketReturn> {
  const createQuery = useCallback(
    () =>
      query(
        scopedQuery(
          collection(db, 'companies', companyId ?? '', 'marketReturns'),
          scope ?? NO_SCOPE,
        ),
        orderBy('date', 'desc'),
        limit(MARKET_RETURNS_LIMIT),
      ),
    [companyId, scope],
  );
  return useLiveQuery(
    companyId && scope ? `marketReturns/${companyId}/${scopeKey(scope)}` : null,
    createQuery,
    parseReturnDoc,
  );
}

/** One market return, live, so a status change shows without a reload. */
export function useMarketReturn(
  companyId: string | null,
  id: string | null,
): LiveDoc<MarketReturn> {
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'marketReturns', id ?? ''),
    [companyId, id],
  );
  return useLiveDoc(
    companyId && id ? `marketReturn/${companyId}/${id}` : null,
    createRef,
    parseReturnDoc,
  );
}

/**
 * Claims to the company, newest first. Needs the composite index on marketClaims
 * (distributorId, submittedAt desc).
 */
export function useMarketClaims(
  companyId: string | null,
  scope: Scope | null,
): LiveList<MarketClaim> {
  const createQuery = useCallback(
    () =>
      query(
        scopedQuery(
          collection(db, 'companies', companyId ?? '', 'marketClaims'),
          scope ?? NO_SCOPE,
        ),
        orderBy('submittedAt', 'desc'),
        limit(MARKET_RETURNS_LIMIT),
      ),
    [companyId, scope],
  );
  return useLiveQuery(
    companyId && scope ? `marketClaims/${companyId}/${scopeKey(scope)}` : null,
    createQuery,
    parseClaimDoc,
  );
}

/** One claim, live. */
export function useMarketClaim(companyId: string | null, id: string | null): LiveDoc<MarketClaim> {
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'marketClaims', id ?? ''),
    [companyId, id],
  );
  return useLiveDoc(
    companyId && id ? `marketClaim/${companyId}/${id}` : null,
    createRef,
    parseClaimDoc,
  );
}

/** Shops read at once; keeps a long list from opening hundreds of reads together. */
const NAME_BATCH = 20;

/**
 * Shop names for the given customer ids (id -> name). The returns carry only the
 * shop id and the customer list is too big to load just for names, so each shop
 * is read by id (a `get`, which the rules check per document, so a distributor
 * reads only its own shops). A shop that cannot be read keeps its id as its name.
 */
export function useCustomerNames(
  companyId: string | null,
  ids: readonly string[],
): { state: Loaded<ReadonlyMap<string, string>>; reload: () => void } {
  const key = [...new Set(ids)]
    .filter((id) => id !== '')
    .sort()
    .join(',');
  const load = useCallback(async () => {
    const unique = key === '' ? [] : key.split(',');
    const names = new Map<string, string>();
    for (let start = 0; start < unique.length; start += NAME_BATCH) {
      const chunk = unique.slice(start, start + NAME_BATCH);
      const snapshots = await Promise.all(
        chunk.map((id) =>
          getDoc(doc(db, 'companies', companyId ?? '', 'customers', id)).catch(() => null),
        ),
      );
      for (const [index, snapshot] of snapshots.entries()) {
        const id = chunk[index] ?? '';
        const name = snapshot?.exists() ? snapshot.data().name : null;
        names.set(id, typeof name === 'string' && name !== '' ? name : id);
      }
    }
    return names as ReadonlyMap<string, string>;
  }, [companyId, key]);
  return useLoad(companyId ? `customerNames/${companyId}/${key}` : null, load);
}
