import { useMemo } from 'react';
import { useReadySession } from '../../app/session-context';
import { useCustomerNames } from '../../data/useMarketReturns';
import { useProducts } from '../../data/useProducts';
import { useTeamUsers } from '../../data/useTeamUsers';
import type { Product } from '../../lib/products';
import type { Scope } from '../../lib/scope';

export type ReturnNames = {
  /** Shop id -> name. */
  customers: ReadonlyMap<string, string>;
  /** Rep uid -> name. */
  reps: ReadonlyMap<string, string>;
  products: ReadonlyMap<string, Product>;
  loading: boolean;
};

/** Names for the market return screens: shops, reps and products. A missing name falls back to its id. */
export function useReturnNames(scope: Scope | null, customerIds: readonly string[]): ReturnNames {
  const session = useReadySession();
  const users = useTeamUsers(session.companyId, scope);
  const products = useProducts(scope ? session.companyId : null);
  const customers = useCustomerNames(scope ? session.companyId : null, customerIds);

  return useMemo(() => {
    const reps = new Map<string, string>();
    if (users.status === 'ready') {
      for (const user of users.rows) if (user.role === 'rep') reps.set(user.uid, user.displayName);
    }
    const productMap = new Map<string, Product>();
    if (products.status === 'ready')
      for (const product of products.rows) productMap.set(product.id, product);
    return {
      customers: customers.state.status === 'ready' ? customers.state.value : new Map(),
      reps,
      products: productMap,
      loading:
        users.status === 'loading' ||
        products.status === 'loading' ||
        customers.state.status === 'loading',
    };
  }, [users, products, customers.state]);
}

export const nameOf = (names: ReadonlyMap<string, string>, id: string): string =>
  names.get(id) ?? id;
