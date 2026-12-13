import { useCallback } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { parseFollowUp, type FollowUp } from '../lib/followUps';
import { scopeKey, type Scope } from '../lib/scope';
import { scopedQuery } from './scopedQuery';
import { useLiveQuery, type LiveList } from './useLive';

const parse = (id: string, data: unknown): FollowUp => parseFollowUp(id, data);

/**
 * Live follow-ups in the caller's scope: one shop's (`customerId`), or all of
 * them. A distributor's query always carries its own distributorId, as the
 * rules require. `openOnly` reads only the open ones, for lists that care
 * about what is still to do.
 */
export function useFollowUps(
  companyId: string | null,
  scope: Scope | null,
  options: { customerId?: string; openOnly?: boolean } = {},
): LiveList<FollowUp> {
  const { customerId, openOnly = false } = options;
  const createQuery = useCallback(() => {
    const own = scope ?? { kind: 'distributor' as const, distributorId: '' };
    let q = scopedQuery(collection(db, 'companies', companyId ?? '', 'followUps'), own);
    if (customerId) q = query(q, where('customerId', '==', customerId));
    if (openOnly) q = query(q, where('status', '==', 'open'));
    return q;
  }, [companyId, scope, customerId, openOnly]);
  const key =
    companyId && scope
      ? `followUps/${companyId}/${scopeKey(scope)}/${customerId ?? 'all'}/${openOnly ? 'open' : 'any'}`
      : null;
  return useLiveQuery(key, createQuery, parse);
}
