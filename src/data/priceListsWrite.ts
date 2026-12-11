import {
  collection,
  doc,
  getDocsFromServer,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  findListNameConflict,
  parsePriceList,
  type DistributorAssignment,
  type OverrideValues,
  type PriceList,
  type PriceListItem,
  type PriceListValues,
} from '../lib/priceLists';
import type { PartialPrices } from '../lib/pricing';
import { addAuditEntry, type AuditActor } from './audit';
import { commitInChunks, type Progress } from './commitInChunks';
import { addPriceHistory } from './priceHistory';

/** Another price list already has this name. */
export class DuplicateListError extends Error {
  constructor() {
    super('Duplicate price list name');
    this.name = 'DuplicateListError';
  }
}

/** Distributors are still assigned to the price list. */
export class PriceListInUseError extends Error {
  constructor() {
    super('Price list is assigned to distributors');
    this.name = 'PriceListInUseError';
  }
}

function listsRef(companyId: string) {
  return collection(db, 'companies', companyId, 'priceLists');
}

function stamp(actor: AuditActor) {
  return { updatedAt: serverTimestamp(), updatedBy: actor.uid };
}

/** Creates or updates a price list. Throws DuplicateListError, or PriceListInUseError when deactivating a list in use. */
export async function savePriceList(params: {
  companyId: string;
  actor: AuditActor;
  previous: PriceList | null;
  values: PriceListValues;
}): Promise<string> {
  const { companyId, actor, previous } = params;
  const values = { ...params.values, name: params.values.name.trim() };

  const snapshot = await getDocsFromServer(listsRef(companyId));
  const lists = snapshot.docs.map((item) => parsePriceList(item.id, item.data()));
  if (findListNameConflict(values.name, lists, previous?.id ?? null))
    throw new DuplicateListError();

  if (previous && previous.active && !values.active) {
    const inUse = await getDocsFromServer(
      query(
        collection(db, 'companies', companyId, 'distributors'),
        where('priceListId', '==', previous.id),
        limit(1),
      ),
    );
    if (!inUse.empty) throw new PriceListInUseError();
  }

  const ref = previous ? doc(listsRef(companyId), previous.id) : doc(listsRef(companyId));
  const batch = writeBatch(db);
  if (previous) {
    batch.update(ref, { ...values, ...stamp(actor) });
  } else {
    batch.set(ref, {
      ...values,
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
      ...stamp(actor),
    });
  }
  const what = !previous
    ? 'priceList.create'
    : previous.active && !values.active
      ? 'priceList.deactivate'
      : !previous.active && values.active
        ? 'priceList.reactivate'
        : 'priceList.update';
  addAuditEntry(batch, companyId, actor, {
    what,
    old: previous
      ? { name: previous.name, effectiveFrom: previous.effectiveFrom, active: previous.active }
      : {},
    new: { ...values },
    extra: { priceListId: ref.id },
  });
  await batch.commit();
  return ref.id;
}

function overridePrices(values: OverrideValues): PartialPrices {
  const prices: PartialPrices = {};
  if (values.companyPrice !== null) prices.companyPrice = values.companyPrice;
  if (values.distributorPrice !== null) prices.distributorPrice = values.distributorPrice;
  return prices;
}

function itemPrices(item: PriceListItem | null): PartialPrices {
  return item && item.active
    ? overridePrices({ companyPrice: item.companyPrice, distributorPrice: item.distributorPrice })
    : {};
}

/**
 * Adds or changes a product's override on a list. A removed override for the
 * same product is reactivated rather than duplicated. The override, its price
 * history entry and its audit entry commit together.
 */
export async function saveOverride(params: {
  companyId: string;
  actor: AuditActor;
  list: PriceList;
  productId: string;
  existing: PriceListItem | null;
  values: OverrideValues;
}): Promise<void> {
  const { companyId, actor, list, productId, existing, values } = params;
  const itemsRef = collection(db, 'companies', companyId, 'priceLists', list.id, 'items');
  const ref = existing ? doc(itemsRef, existing.id) : doc(itemsRef);
  const old = itemPrices(existing);
  const next = overridePrices(values);

  const batch = writeBatch(db);
  if (existing) {
    batch.update(ref, { ...values, active: true, ...stamp(actor) });
  } else {
    batch.set(ref, {
      productId,
      ...values,
      active: true,
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
      ...stamp(actor),
    });
  }
  addPriceHistory(batch, {
    companyId,
    parent: 'priceLists',
    parentId: list.id,
    actor,
    source: 'priceList',
    old,
    new: next,
    productId,
  });
  addAuditEntry(batch, companyId, actor, {
    what: 'priceList.override',
    old: { ...old },
    new: { ...next },
    extra: { priceListId: list.id, productId },
  });
  await batch.commit();
}

/** Removes an override. It stays as a document with active = false, because it has history. */
export async function removeOverride(params: {
  companyId: string;
  actor: AuditActor;
  list: PriceList;
  item: PriceListItem;
}): Promise<void> {
  const { companyId, actor, list, item } = params;
  const old = itemPrices(item);
  const batch = writeBatch(db);
  batch.update(doc(db, 'companies', companyId, 'priceLists', list.id, 'items', item.id), {
    active: false,
    ...stamp(actor),
  });
  addPriceHistory(batch, {
    companyId,
    parent: 'priceLists',
    parentId: list.id,
    actor,
    source: 'priceList',
    old,
    new: {},
    productId: item.productId,
  });
  addAuditEntry(batch, companyId, actor, {
    what: 'priceList.overrideRemove',
    old: { ...old },
    new: {},
    extra: { priceListId: list.id, productId: item.productId },
  });
  await batch.commit();
}

/** Assigns distributors to a price list, or clears their assignment (null). */
export async function assignPriceList(params: {
  companyId: string;
  actor: AuditActor;
  distributors: readonly DistributorAssignment[];
  priceListId: string | null;
  onProgress?: (progress: Progress) => void;
}): Promise<void> {
  const { companyId, actor, priceListId, onProgress } = params;
  const items = params.distributors.filter((item) => item.priceListId !== (priceListId ?? ''));
  await commitInChunks({
    items,
    writesOf: () => 2,
    onProgress,
    write: (batch, item) => {
      batch.update(doc(db, 'companies', companyId, 'distributors', item.id), {
        priceListId,
        ...stamp(actor),
      });
      addAuditEntry(batch, companyId, actor, {
        what: 'distributor.priceList',
        old: { priceListId: item.priceListId },
        new: { priceListId: priceListId ?? '' },
        extra: { distributorId: item.id },
      });
    },
  });
}
