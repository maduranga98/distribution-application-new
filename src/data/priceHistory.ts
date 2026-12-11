import { collection, doc, serverTimestamp, type WriteBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { PRICE_FIELDS, type PartialPrices, type PriceField, type Prices } from '../lib/pricing';
import type { PriceSource } from '../lib/productHistory';
import { actorRecord, type AuditActor } from './audit';

/** The chosen fields of a set of prices. */
export function pickPrices(prices: PartialPrices, fields: readonly PriceField[]): PartialPrices {
  const picked: PartialPrices = {};
  for (const field of fields) {
    const value = prices[field];
    if (value !== undefined) picked[field] = value;
  }
  return picked;
}

/** The price fields whose values differ, in a fixed order. */
export function differingFields(before: PartialPrices, after: PartialPrices): PriceField[] {
  return PRICE_FIELDS.filter((field) => before[field] !== after[field]);
}

/**
 * Adds a create-only price history entry (who, when, source, old, new) under
 * companies/{companyId}/{parent}/{parentId}/priceHistory to a batch, so it
 * commits atomically with the price change. `old` and `new` hold only the
 * prices that changed. The rules require `at` to be the server time.
 */
export function addPriceHistory(
  batch: WriteBatch,
  params: {
    companyId: string;
    parent: 'products' | 'priceLists';
    parentId: string;
    actor: AuditActor;
    source: PriceSource;
    old: PartialPrices;
    new: PartialPrices;
    /** For a price list entry: the product whose override changed. */
    productId?: string;
  },
): void {
  const { companyId, parent, parentId, actor, source, productId } = params;
  batch.set(doc(collection(db, 'companies', companyId, parent, parentId, 'priceHistory')), {
    at: serverTimestamp(),
    by: actorRecord(actor),
    source,
    old: params.old,
    new: params.new,
    ...(productId ? { productId } : {}),
  });
}

/** A full set of prices as a partial one. */
export function asPartial(prices: Prices): PartialPrices {
  return { ...prices };
}
