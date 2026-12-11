import { useCallback } from 'react';
import { collection, doc } from 'firebase/firestore';
import { db } from '../firebase';
import {
  parseAssignment,
  parsePriceList,
  parsePriceListItem,
  type DistributorAssignment,
  type PriceList,
  type PriceListItem,
} from '../lib/priceLists';
import { useLiveDoc, useLiveQuery, type LiveDoc, type LiveList } from './useLive';

export function usePriceLists(companyId: string | null): LiveList<PriceList> {
  const createQuery = useCallback(
    () => collection(db, 'companies', companyId ?? '', 'priceLists'),
    [companyId],
  );
  return useLiveQuery(companyId ? `${companyId}/priceLists` : null, createQuery, parsePriceList);
}

export function usePriceList(companyId: string | null, id: string | null): LiveDoc<PriceList> {
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'priceLists', id ?? ''),
    [companyId, id],
  );
  return useLiveDoc(
    companyId && id ? `${companyId}/priceLists/${id}` : null,
    createRef,
    parsePriceList,
  );
}

/** Every override document of a list, removed ones included (they carry active = false). */
export function usePriceListItems(
  companyId: string | null,
  listId: string | null,
): LiveList<PriceListItem> {
  const createQuery = useCallback(
    () => collection(db, 'companies', companyId ?? '', 'priceLists', listId ?? '', 'items'),
    [companyId, listId],
  );
  return useLiveQuery(
    companyId && listId ? `${companyId}/priceLists/${listId}/items` : null,
    createQuery,
    parsePriceListItem,
  );
}

/** Each distributor with the price list it is assigned (if any). */
export function useDistributorAssignments(
  companyId: string | null,
): LiveList<DistributorAssignment> {
  const createQuery = useCallback(
    () => collection(db, 'companies', companyId ?? '', 'distributors'),
    [companyId],
  );
  return useLiveQuery(
    companyId ? `${companyId}/distributors/assignments` : null,
    createQuery,
    parseAssignment,
  );
}
