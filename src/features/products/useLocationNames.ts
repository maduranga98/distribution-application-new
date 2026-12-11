import { useMemo } from 'react';
import { useDistributors } from '../../data/useDistributors';
import { useStores } from '../../data/useProductRecords';
import type { LocationNames } from './locations';

/** Names of stores and distributors, for labelling stock locations. */
export function useLocationNames(companyId: string): LocationNames {
  const stores = useStores(companyId);
  const distributors = useDistributors(companyId);
  return useMemo(
    () => ({
      stores: new Map(
        stores.status === 'ready' ? stores.rows.map((item) => [item.id, item.name]) : [],
      ),
      distributors: new Map(
        distributors.status === 'ready'
          ? distributors.distributors.map((item) => [item.id, item.name])
          : [],
      ),
    }),
    [stores, distributors],
  );
}
