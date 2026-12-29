import { useCallback } from 'react';
import { collection, doc } from 'firebase/firestore';
import { db } from '../firebase';
import { parseCosting, type Costing } from '../lib/costing';
import { useLiveDoc, useLiveQuery, type LiveDoc, type LiveList } from './useLive';

/** Live costing of every costed product. Owner and manager only. */
export function useCostings(companyId: string | null): LiveList<Costing> {
  const createQuery = useCallback(
    () => collection(db, 'companies', companyId ?? '', 'productCostings'),
    [companyId],
  );
  return useLiveQuery(companyId ? `${companyId}/productCostings` : null, createQuery, parseCosting);
}

/** Live costing of one product; 'missing' until it is first saved. */
export function useCosting(companyId: string | null, productId: string): LiveDoc<Costing> {
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'productCostings', productId),
    [companyId, productId],
  );
  return useLiveDoc(
    companyId && productId ? `${companyId}/productCostings/${productId}` : null,
    createRef,
    parseCosting,
  );
}
