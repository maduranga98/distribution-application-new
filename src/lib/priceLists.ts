/**
 * Price lists: named lists (Standard, Wholesale) with per-product overrides
 * and an effective-from date. A distributor can be assigned one list.
 *
 * A list stores overrides for the two selling prices only: companyPrice (the
 * company's price to distributors) and distributorPrice (the distributor's
 * price to shops). Cost and MRP always come from the product. An override may
 * cover one price or both. Money is integer LKR cents per base unit.
 */

import { z } from 'zod';
import { isDateString } from './dates';
import { MAX_PRICE_CENTS } from './pricing';
import { isRecord, readBool, readDate, readText } from './readers';

export const PRICE_LIST_NAME_MAX = 60;

export type PriceList = {
  id: string;
  name: string;
  /** YYYY-MM-DD: the list applies from this Colombo date. */
  effectiveFrom: string;
  active: boolean;
  createdAt: Date | null;
};

export type PriceListValues = { name: string; effectiveFrom: string; active: boolean };

export const priceListSchema = z.object({
  name: z
    .string({ error: 'products.error.required' })
    .trim()
    .min(1, { error: 'products.error.required' })
    .max(PRICE_LIST_NAME_MAX, { error: 'products.error.tooLong' }),
  effectiveFrom: z
    .string({ error: 'products.error.required' })
    .refine((value) => isDateString(value), { error: 'products.error.date' }),
  active: z.boolean(),
});

export function emptyPriceListValues(today: string): PriceListValues {
  return { name: '', effectiveFrom: today, active: true };
}

export function parsePriceList(id: string, raw: unknown): PriceList {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    name: readText(data, 'name'),
    effectiveFrom: readText(data, 'effectiveFrom'),
    active: readBool(data, 'active', true),
    createdAt: readDate(data, 'createdAt'),
  };
}

export type PriceListStatus = 'active' | 'scheduled' | 'inactive';

/** Inactive, or active but not yet in effect on `today` (scheduled), or in effect. */
export function priceListStatus(list: PriceList, today: string): PriceListStatus {
  if (!list.active) return 'inactive';
  return list.effectiveFrom > today ? 'scheduled' : 'active';
}

export function sortPriceLists(lists: readonly PriceList[]): PriceList[] {
  return [...lists].sort((a, b) => a.name.localeCompare(b.name));
}

export function findListNameConflict(
  name: string,
  lists: readonly PriceList[],
  selfId: string | null,
): PriceList | null {
  const key = name.trim().toLowerCase();
  return lists.find((item) => item.id !== selfId && item.name.trim().toLowerCase() === key) ?? null;
}

// ---------------------------------------------------------------- overrides

export type PriceListItem = {
  id: string;
  productId: string;
  /** null when this override does not cover the price. */
  companyPrice: number | null;
  distributorPrice: number | null;
  /** An override that was removed stays as a document with active = false. */
  active: boolean;
  updatedAt: Date | null;
};

function readOptionalInt(source: Record<string, unknown>, key: string): number | null {
  const value = source[key];
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
}

export function parsePriceListItem(id: string, raw: unknown): PriceListItem {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    productId: readText(data, 'productId'),
    companyPrice: readOptionalInt(data, 'companyPrice'),
    distributorPrice: readOptionalInt(data, 'distributorPrice'),
    active: readBool(data, 'active', true),
    updatedAt: readDate(data, 'updatedAt'),
  };
}

export type OverrideValues = { companyPrice: number | null; distributorPrice: number | null };

/**
 * The override form for a product with this MRP. At least one price is
 * needed, amounts cannot be negative, and neither may exceed the MRP.
 */
export function overrideSchema(mrp: number) {
  const amount = z
    .number({ error: 'products.error.number' })
    .int({ error: 'products.error.number' })
    .min(0, { error: 'products.error.negativePrice' })
    .max(MAX_PRICE_CENTS, { error: 'products.error.priceTooLarge' })
    .nullable();
  return z
    .object({ companyPrice: amount, distributorPrice: amount })
    .superRefine((values, context) => {
      if (values.companyPrice === null && values.distributorPrice === null) {
        context.addIssue({
          code: 'custom',
          path: ['companyPrice'],
          message: 'products.error.overrideEmpty',
        });
      }
      for (const field of ['companyPrice', 'distributorPrice'] as const) {
        const value = values[field];
        if (value !== null && value > mrp) {
          context.addIssue({ code: 'custom', path: [field], message: 'products.error.aboveMrp' });
        }
      }
    });
}

/**
 * The newest active override per product. If a product has more than one
 * (two people adding it at once), the most recently updated wins.
 */
export function indexOverrides(items: readonly PriceListItem[]): Map<string, PriceListItem> {
  const result = new Map<string, PriceListItem>();
  for (const item of items) {
    if (!item.active) continue;
    const current = result.get(item.productId);
    const newer =
      !current || (item.updatedAt?.getTime() ?? 0) >= (current.updatedAt?.getTime() ?? 0);
    if (newer) result.set(item.productId, item);
  }
  return result;
}

export type ProductPrices = { companyPrice: number; distributorPrice: number };

export type EffectivePrices = ProductPrices & {
  /** Which prices came from the list rather than the product. */
  overridden: { companyPrice: boolean; distributorPrice: boolean };
};

/**
 * The prices a distributor on `list` pays and charges for a product. The list
 * counts only when it is active and effective on `today`; otherwise the
 * product's own prices apply.
 */
export function effectivePrices(
  product: ProductPrices,
  list: PriceList | null,
  overrides: ReadonlyMap<string, PriceListItem>,
  productId: string,
  today: string,
): EffectivePrices {
  const base: EffectivePrices = {
    companyPrice: product.companyPrice,
    distributorPrice: product.distributorPrice,
    overridden: { companyPrice: false, distributorPrice: false },
  };
  if (!list || priceListStatus(list, today) !== 'active') return base;
  const item = overrides.get(productId);
  if (!item) return base;
  return {
    companyPrice: item.companyPrice ?? product.companyPrice,
    distributorPrice: item.distributorPrice ?? product.distributorPrice,
    overridden: {
      companyPrice: item.companyPrice !== null,
      distributorPrice: item.distributorPrice !== null,
    },
  };
}

// ------------------------------------------------------------- assignments

export type DistributorAssignment = {
  id: string;
  code: string;
  name: string;
  active: boolean;
  /** The assigned price list, or an empty string. */
  priceListId: string;
};

export function parseAssignment(id: string, raw: unknown): DistributorAssignment {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    code: readText(data, 'code'),
    name: readText(data, 'name'),
    active: readBool(data, 'active', true),
    priceListId: readText(data, 'priceListId'),
  };
}

/** Counts how many distributors use each price list. */
export function countAssignments(
  assignments: readonly DistributorAssignment[],
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const item of assignments) {
    if (item.priceListId) counts.set(item.priceListId, (counts.get(item.priceListId) ?? 0) + 1);
  }
  return counts;
}
