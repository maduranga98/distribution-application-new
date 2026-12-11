import { useCallback, useMemo } from 'react';
import { doc } from 'firebase/firestore';
import { db } from '../firebase';
import { todayColombo } from '../lib/dates';
import {
  effectivePrices,
  indexOverrides,
  parseAssignment,
  type DistributorAssignment,
} from '../lib/priceLists';
import type { Product } from '../lib/products';
import { useLiveDoc } from './useLive';
import { usePriceList, usePriceListItems } from './usePriceLists';

export type SuggestedPrice = {
  /** What the distributor pays the company per base unit, in cents. */
  unitPrice: number;
  /** The price came from the distributor's price list rather than the product. */
  fromList: boolean;
};

export type DistributorPricing = {
  loading: boolean;
  error: string | null;
  /** The name of the price list that applies today, or an empty string. */
  listName: string;
  priceOf: (product: Product) => SuggestedPrice;
};

/**
 * The prices a distributor pays the company: the product's company price, or
 * the override on the price list assigned to it when that list is active and
 * in effect today. These are suggestions for the form; placeOrder works out
 * the real price on the server. Both a distributor (its own document) and
 * staff can read what this needs.
 */
export function useDistributorPricing(
  companyId: string | null,
  distributorId: string | null,
): DistributorPricing {
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'distributors', distributorId ?? ''),
    [companyId, distributorId],
  );
  const assignment = useLiveDoc<DistributorAssignment>(
    companyId && distributorId ? `${companyId}/distributors/${distributorId}/assignment` : null,
    createRef,
    parseAssignment,
  );
  const listId = assignment.status === 'ready' ? assignment.value.priceListId : '';
  const list = usePriceList(companyId, listId || null);
  const items = usePriceListItems(companyId, listId || null);

  return useMemo(() => {
    const today = todayColombo();
    const states = listId ? [assignment, list, items] : [assignment];
    const failed = states.find((state) => state.status === 'error');
    const loading = states.some((state) => state.status === 'loading');
    const activeList = list.status === 'ready' ? list.value : null;
    const overrides = indexOverrides(items.status === 'ready' ? items.rows : []);
    const priceOf = (product: Product): SuggestedPrice => {
      const prices = effectivePrices(product, activeList, overrides, product.id, today);
      return { unitPrice: prices.companyPrice, fromList: prices.overridden.companyPrice };
    };
    const applies = activeList !== null && activeList.active && activeList.effectiveFrom <= today;
    return {
      loading,
      error: failed && 'message' in failed ? failed.message : null,
      listName: applies && activeList ? activeList.name : '',
      priceOf,
    };
  }, [assignment, list, items, listId]);
}
