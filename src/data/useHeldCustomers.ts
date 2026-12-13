import { useCallback } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { parseCustomer, type Customer } from '../lib/customers';
import { scopeKey, type Scope } from '../lib/scope';
import { scopedQuery } from './scopedQuery';
import { useLiveQuery, type LiveList } from './useLive';

const parse = (id: string, data: unknown): Customer => parseCustomer(id, data);

/** Live: the shops on credit hold in the caller's scope. */
export function useHeldCustomers(
  companyId: string | null,
  scope: Scope | null,
): LiveList<Customer> {
  const createQuery = useCallback(() => {
    const own = scope ?? { kind: 'distributor' as const, distributorId: '' };
    return query(
      scopedQuery(collection(db, 'companies', companyId ?? '', 'customers'), own),
      where('creditHold', '==', true),
    );
  }, [companyId, scope]);
  return useLiveQuery(
    companyId && scope ? `heldCustomers/${companyId}/${scopeKey(scope)}` : null,
    createQuery,
    parse,
  );
}
