import {
  collection,
  doc,
  getDocsFromServer,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { applicableRows, type PriceChangeRow, type PriceField } from '../lib/pricing';
import {
  auditAction,
  changedPriceFields,
  createdValues,
  findConflicts,
  parseProduct,
  pricesOf,
  storedChanges,
  storedFieldsOf,
  toStoredFields,
  type Conflicts,
  type Product,
  type ProductFormValues,
} from '../lib/products';
import { addAuditEntry, type AuditActor } from './audit';
import { commitInChunks, type Progress } from './commitInChunks';
import { addPriceHistory, pickPrices } from './priceHistory';
import { deleteProductImage, uploadProductImage } from './productImage';

/** Another product already uses the code or barcode. */
export class DuplicateProductError extends Error {
  readonly conflicts: Conflicts;
  constructor(conflicts: Conflicts) {
    super('Duplicate product code or barcode');
    this.name = 'DuplicateProductError';
    this.conflicts = conflicts;
  }
}

/** Prices changed between the bulk price preview and the commit. */
export class StalePriceChangeError extends Error {
  constructor() {
    super('Prices changed since the preview');
    this.name = 'StalePriceChangeError';
  }
}

export function productsRef(companyId: string) {
  return collection(db, 'companies', companyId, 'products');
}

/**
 * Checks code and barcode against the server (never the cache). Firestore has
 * no unique constraint, so a true simultaneous race remains possible.
 */
async function assertUnique(
  companyId: string,
  fields: { code: string; barcode: string },
  selfId: string | null,
): Promise<void> {
  const [byCode, byBarcode] = await Promise.all([
    getDocsFromServer(query(productsRef(companyId), where('code', '==', fields.code))),
    fields.barcode === ''
      ? Promise.resolve(null)
      : getDocsFromServer(query(productsRef(companyId), where('barcode', '==', fields.barcode))),
  ]);
  const others = [...byCode.docs, ...(byBarcode?.docs ?? [])].map((item) =>
    parseProduct(item.id, item.data()),
  );
  const conflicts = findConflicts(fields, others, selfId);
  if (conflicts.code || conflicts.barcode) throw new DuplicateProductError(conflicts);
}

export type ImageChange = { kind: 'keep' } | { kind: 'replace'; blob: Blob } | { kind: 'remove' };

export type SaveResult = { id: string; changed: boolean };

/**
 * Creates a product, or updates `previous`. The product, its audit entry and
 * (when prices are new or changed) its price history entry commit in one
 * atomic batch. An uploaded image is deleted again if the batch fails, and an
 * image that was replaced or removed is deleted after it succeeds.
 * Throws DuplicateProductError for a taken code or barcode.
 */
export async function saveProduct(params: {
  companyId: string;
  actor: AuditActor;
  previous: Product | null;
  values: ProductFormValues;
  image: ImageChange;
}): Promise<SaveResult> {
  const { companyId, actor, previous, values, image } = params;
  const next = toStoredFields(values);
  const before = previous ? storedFieldsOf(previous) : null;
  const changes = before ? storedChanges(before, next) : createdValues(next);
  if (before && Object.keys(changes.new).length === 0 && image.kind === 'keep') {
    return { id: previous?.id ?? '', changed: false };
  }

  await assertUnique(
    companyId,
    { code: String(next.code), barcode: String(next.barcode) },
    previous?.id ?? null,
  );

  const ref = previous ? doc(productsRef(companyId), previous.id) : doc(productsRef(companyId));
  const uploaded =
    image.kind === 'replace' ? await uploadProductImage(companyId, ref.id, image.blob) : null;
  const imageFields =
    image.kind === 'keep' ? {} : { imageUrl: uploaded?.url ?? '', imagePath: uploaded?.path ?? '' };

  try {
    const batch = writeBatch(db);
    const stamp = { updatedAt: serverTimestamp(), updatedBy: actor.uid };
    if (previous) {
      batch.update(ref, { ...changes.new, ...imageFields, ...stamp });
    } else {
      batch.set(ref, {
        ...next,
        imageUrl: '',
        imagePath: '',
        ...imageFields,
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
        ...stamp,
      });
    }

    const newPrices = pricesOf(values);
    const oldPrices = previous ? pricesOf(previous) : null;
    const changedPrices: PriceField[] = oldPrices
      ? changedPriceFields(oldPrices, newPrices)
      : ['cost', 'companyPrice', 'distributorPrice', 'mrp'];
    if (changedPrices.length > 0) {
      addPriceHistory(batch, {
        companyId,
        parent: 'products',
        parentId: ref.id,
        actor,
        source: 'form',
        old: oldPrices ? pickPrices(oldPrices, changedPrices) : {},
        new: pickPrices(newPrices, changedPrices),
      });
    }

    const auditOld = { ...changes.old };
    const auditNew = { ...changes.new };
    if (image.kind !== 'keep') {
      auditOld.imagePath = previous?.imagePath ?? '';
      auditNew.imagePath = uploaded?.path ?? '';
    }
    addAuditEntry(batch, companyId, actor, {
      what: auditAction(before, next),
      old: auditOld,
      new: auditNew,
      extra: { productId: ref.id },
    });
    await batch.commit();
  } catch (error) {
    if (uploaded) await deleteProductImage(uploaded.path);
    throw error;
  }

  if (previous?.imagePath && image.kind !== 'keep') await deleteProductImage(previous.imagePath);
  return { id: ref.id, changed: true };
}

type BulkSource = 'form' | 'bulk';

function stamp(actor: AuditActor) {
  return { updatedAt: serverTimestamp(), updatedBy: actor.uid };
}

/** Sets products active or inactive (nothing is deleted). Products already in that state are skipped. */
export async function setProductsActive(params: {
  companyId: string;
  actor: AuditActor;
  products: readonly Product[];
  active: boolean;
  source?: BulkSource;
  onProgress?: (progress: Progress) => void;
}): Promise<number> {
  const { companyId, actor, active, source = 'bulk', onProgress } = params;
  const items = params.products.filter((product) => product.active !== active);
  await commitInChunks({
    items,
    writesOf: () => 2,
    onProgress,
    write: (batch: WriteBatch, product) => {
      batch.update(doc(productsRef(companyId), product.id), { active, ...stamp(actor) });
      addAuditEntry(batch, companyId, actor, {
        what: active ? 'product.reactivate' : 'product.deactivate',
        old: { active: product.active },
        new: { active },
        extra: { productId: product.id, source },
      });
    },
  });
  return items.length;
}

/** Moves products to another category. Products already in it are skipped. */
export async function setProductsCategory(params: {
  companyId: string;
  actor: AuditActor;
  products: readonly Product[];
  categoryId: string;
  onProgress?: (progress: Progress) => void;
}): Promise<number> {
  const { companyId, actor, categoryId, onProgress } = params;
  const items = params.products.filter((product) => product.categoryId !== categoryId);
  await commitInChunks({
    items,
    writesOf: () => 2,
    onProgress,
    write: (batch, product) => {
      batch.update(doc(productsRef(companyId), product.id), { categoryId, ...stamp(actor) });
      addAuditEntry(batch, companyId, actor, {
        what: 'product.update',
        old: { categoryId: product.categoryId },
        new: { categoryId },
        extra: { productId: product.id, source: 'bulk' },
      });
    },
  });
  return items.length;
}

/**
 * Applies a previewed percentage price change. Rows with problems or nothing
 * to change are skipped. The current prices are read from the server first: if
 * any selected product's prices differ from the preview, nothing is written
 * (StalePriceChangeError). Each product writes its new prices, a price history
 * entry and an audit entry, three writes, in batches of at most 400.
 */
export async function applyPriceChange(params: {
  companyId: string;
  actor: AuditActor;
  rows: readonly PriceChangeRow[];
  onProgress?: (progress: Progress) => void;
}): Promise<number> {
  const { companyId, actor, onProgress } = params;
  const items = applicableRows(params.rows);
  if (items.length === 0) return 0;

  const snapshot = await getDocsFromServer(productsRef(companyId));
  const fresh = new Map(snapshot.docs.map((item) => [item.id, parseProduct(item.id, item.data())]));
  const stale = items.some((row) => {
    const current = fresh.get(row.id);
    return !current || changedPriceFields(pricesOf(current), row.old).length > 0;
  });
  if (stale) throw new StalePriceChangeError();

  await commitInChunks({
    items,
    writesOf: () => 3,
    onProgress,
    write: (batch, row) => {
      const old = pickPrices(row.old, row.changed);
      const next = pickPrices(row.next, row.changed);
      batch.update(doc(productsRef(companyId), row.id), { ...next, ...stamp(actor) });
      addPriceHistory(batch, {
        companyId,
        parent: 'products',
        parentId: row.id,
        actor,
        source: 'bulk',
        old,
        new: next,
      });
      addAuditEntry(batch, companyId, actor, {
        what: 'product.update',
        old: { ...old },
        new: { ...next },
        extra: { productId: row.id, source: 'bulk' },
      });
    },
  });
  return items.length;
}
