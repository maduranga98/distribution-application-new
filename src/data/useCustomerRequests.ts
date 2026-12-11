import { useCallback, useMemo } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { parseCustomerRequest, sortQueue, type CustomerRequest } from '../lib/customerRequests';
import { scopeKey, type Scope } from '../lib/scope';
import { scopedQuery } from './scopedQuery';
import { useLiveQuery, type LiveList } from './useLive';

/**
 * Live approval queue: requests still pending_approval, oldest first, for the
 * company or for the caller's distributor.
 */
export function useCustomerRequests(
  companyId: string,
  scope: Scope | null,
  defaultCreditDays: number,
): LiveList<CustomerRequest> {
  const key = scope ? `customerRequests/${companyId}/${scopeKey(scope)}` : null;
  const createQuery = useCallback(
    () =>
      query(
        scopedQuery(
          collection(db, 'companies', companyId, 'customerRequests'),
          scope ?? { kind: 'distributor', distributorId: '' },
        ),
        where('status', '==', 'pending_approval'),
      ),
    [companyId, scope],
  );
  const parse = useCallback(
    (id: string, data: unknown) =>
      parseCustomerRequest(id, data, { creditDays: defaultCreditDays }),
    [defaultCreditDays],
  );
  const live = useLiveQuery<CustomerRequest>(key, createQuery, parse);
  return useMemo<LiveList<CustomerRequest>>(
    () => (live.status === 'ready' ? { status: 'ready', rows: sortQueue(live.rows) } : live),
    [live],
  );
}
