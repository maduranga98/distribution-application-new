import { useMemo } from 'react';
import { useReadySession } from '../../app/session-context';
import { useProducts } from '../../data/useProducts';
import { useTeamUsers } from '../../data/useTeamUsers';
import { useVehicles } from '../../data/useVehicles';
import type { LiveList } from '../../data/useLive';
import type { Product } from '../../lib/products';
import type { Scope } from '../../lib/scope';

export type ClosingNames = {
  /** Vehicle id -> registration number. */
  vehicles: ReadonlyMap<string, string>;
  /** Rep uid -> name. */
  reps: ReadonlyMap<string, string>;
  products: ReadonlyMap<string, Product>;
  loading: boolean;
  error: string | null;
};

function failure(...lists: LiveList<unknown>[]): string | null {
  for (const list of lists) if (list.status === 'error') return list.message;
  return null;
}

/** Names for the closing screens: vehicles, reps and products. */
export function useClosingNames(scope: Scope | null): ClosingNames {
  const session = useReadySession();
  const vehicles = useVehicles(session.companyId, scope);
  const users = useTeamUsers(session.companyId, scope);
  const products = useProducts(scope ? session.companyId : null);

  return useMemo(() => {
    const vehicleNames = new Map<string, string>();
    const repNames = new Map<string, string>();
    const productMap = new Map<string, Product>();
    if (vehicles.status === 'ready') {
      for (const vehicle of vehicles.rows) vehicleNames.set(vehicle.id, vehicle.registrationNo);
    }
    if (users.status === 'ready') {
      for (const user of users.rows)
        if (user.role === 'rep') repNames.set(user.uid, user.displayName);
    }
    if (products.status === 'ready') {
      for (const product of products.rows) productMap.set(product.id, product);
    }
    return {
      vehicles: vehicleNames,
      reps: repNames,
      products: productMap,
      loading: [vehicles, users, products].some((list) => list.status === 'loading'),
      error: failure(vehicles, users, products),
    };
  }, [vehicles, users, products]);
}

/** A product's name, or its id while the catalogue has not loaded it. */
export function productName(names: ClosingNames, productId: string): string {
  return names.products.get(productId)?.name ?? productId;
}
