import { useCallback } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { parseCustomer, type Customer } from '../lib/customers';
import { scopeKey, type Scope } from '../lib/scope';
import { scopedQuery } from './scopedQuery';
import { useLoad, type Loaded } from './useLoad';

/**
 * Customers with a balance other than zero (the ones the Balances page lists),
 * read once and again on `reload`. Needs the composite index on customers
 * (distributorId, balance) for a distributor's query.
 */
export function useBalanceCustomers(
  companyId: string | null,
  scope: Scope | null,
): { state: Loaded<Customer[]>; reload: () => void } {
  const load = useCallback(async () => {
    const own = scope ?? { kind: 'distributor' as const, distributorId: '' };
    const snapshot = await getDocs(
      query(
        scopedQuery(collection(db, 'companies', companyId ?? '', 'customers'), own),
        where('balance', '!=', 0),
      ),
    );
    return snapshot.docs.map((item) => parseCustomer(item.id, item.data()));
  }, [companyId, scope]);
  return useLoad(companyId && scope ? `balanceCustomers/${companyId}/${scopeKey(scope)}` : null, load);
}
