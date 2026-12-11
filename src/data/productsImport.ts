import {
  collection,
  doc,
  getDocsFromServer,
  serverTimestamp,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { parseCatalogItem } from '../lib/catalog';
import { PRICE_FIELDS } from '../lib/pricing';
import {
  chunkByWrites,
  committableRows,
  isPendingId,
  pendingId,
  planImport,
  writesForRow,
  type ImportPlanRow,
  type ImportRow,
} from '../lib/productImport';
import {
  changedPriceFields,
  parseProduct,
  pricesOf,
  storedChanges,
  storedFieldsOf,
  toStoredFields,
  type Product,
  type ProductFormValues,
} from '../lib/products';
import { addAuditEntry, type AuditActor } from './audit';
import { commitInChunks, PartialWriteError, type Progress } from './commitInChunks';
import { addPriceHistory, pickPrices } from './priceHistory';
import { productsRef } from './productsWrite';

/** Products, categories or brands changed between the import preview and the commit. */
export class StaleImportError extends Error {
  constructor() {
    super('Products changed since the preview');
    this.name = 'StaleImportError';
  }
}

export type ImportResult = { created: number; updated: number };

type NewItem = { kind: 'categories' | 'brands'; name: string };

function stamp(actor: AuditActor) {
  return { updatedAt: serverTimestamp(), updatedBy: actor.uid };
}

/** Creates the categories and brands an import needs; returns pending id -> real id. */
async function createCatalogItems(
  companyId: string,
  actor: AuditActor,
  items: readonly NewItem[],
): Promise<Map<string, string>> {
  const created = new Map<string, string>();
  await commitInChunks({
    items,
    writesOf: () => 2,
    write: (batch: WriteBatch, item) => {
      const ref = doc(collection(db, 'companies', companyId, item.kind));
      const noun = item.kind === 'categories' ? 'category' : 'brand';
      batch.set(ref, {
        name: item.name,
        active: true,
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
        ...stamp(actor),
      });
      addAuditEntry(batch, companyId, actor, {
        what: `${noun}.create`,
        old: {},
        new: { name: item.name, active: true },
        extra: { [`${noun}Id`]: ref.id, source: 'import' },
      });
      created.set(pendingId(noun, item.name), ref.id);
    },
  });
  return created;
}

function withRealIds(
  values: ProductFormValues,
  created: ReadonlyMap<string, string>,
): ProductFormValues {
  const resolve = (id: string): string => (isPendingId(id) ? (created.get(id) ?? id) : id);
  return { ...values, categoryId: resolve(values.categoryId), brandId: resolve(values.brandId) };
}

function writeRow(
  batch: WriteBatch,
  companyId: string,
  actor: AuditActor,
  row: ImportPlanRow,
  values: ProductFormValues,
  existing: ReadonlyMap<string, Product>,
): void {
  const next = toStoredFields(values);
  const current = row.existingId ? existing.get(row.existingId) : undefined;
  if (current) {
    const ref = doc(productsRef(companyId), current.id);
    const changes = storedChanges(storedFieldsOf(current), next);
    batch.update(ref, { ...changes.new, ...stamp(actor) });
    const fields = changedPriceFields(pricesOf(current), pricesOf(values));
    if (fields.length > 0) {
      addPriceHistory(batch, {
        companyId,
        parent: 'products',
        parentId: ref.id,
        actor,
        source: 'import',
        old: pickPrices(pricesOf(current), fields),
        new: pickPrices(pricesOf(values), fields),
      });
    }
    addAuditEntry(batch, companyId, actor, {
      what: 'product.update',
      old: changes.old,
      new: changes.new,
      extra: { productId: ref.id, source: 'import' },
    });
    return;
  }
  const ref = doc(productsRef(companyId));
  batch.set(ref, {
    ...next,
    imageUrl: '',
    imagePath: '',
    createdAt: serverTimestamp(),
    createdBy: actor.uid,
    ...stamp(actor),
  });
  addPriceHistory(batch, {
    companyId,
    parent: 'products',
    parentId: ref.id,
    actor,
    source: 'import',
    old: {},
    new: pickPrices(pricesOf(values), PRICE_FIELDS),
  });
  addAuditEntry(batch, companyId, actor, {
    what: 'product.create',
    old: {},
    new: { ...next },
    extra: { productId: ref.id, source: 'import' },
  });
}

/**
 * Commits the create and update rows of an import: new categories and brands
 * first, then each product with its audit entry and, when prices are new or
 * changed, a price history entry, in batches of at most 400 writes. The plan
 * is rebuilt from fresh server data first; if any row would now do something
 * different from the preview, nothing is written (StaleImportError). A failure
 * after the first batch throws PartialWriteError; saved batches stay saved, and
 * running the same file again finishes the job because rows match by code and
 * categories and brands by name.
 */
export async function importProducts(params: {
  companyId: string;
  actor: AuditActor;
  rows: readonly ImportRow[];
  previewed: readonly ImportPlanRow[];
  onProgress?: (progress: Progress) => void;
}): Promise<ImportResult> {
  const { companyId, actor, rows, previewed, onProgress } = params;

  const [productDocs, categoryDocs, brandDocs] = await Promise.all([
    getDocsFromServer(productsRef(companyId)),
    getDocsFromServer(collection(db, 'companies', companyId, 'categories')),
    getDocsFromServer(collection(db, 'companies', companyId, 'brands')),
  ]);
  const products = productDocs.docs.map((item) => parseProduct(item.id, item.data()));
  const replanned = planImport(rows, {
    products,
    categories: categoryDocs.docs.map((item) => parseCatalogItem(item.id, item.data())),
    brands: brandDocs.docs.map((item) => parseCatalogItem(item.id, item.data())),
  });
  const stale = previewed.some((row) => {
    const now = replanned.rows.find((candidate) => candidate.rowNumber === row.rowNumber);
    return !now || now.action !== row.action || now.existingId !== row.existingId;
  });
  if (stale) throw new StaleImportError();

  const todo = committableRows(replanned);
  const existing = new Map(products.map((item) => [item.id, item]));
  const newItems: NewItem[] = [
    ...replanned.newCategories.map((name): NewItem => ({ kind: 'categories', name })),
    ...replanned.newBrands.map((name): NewItem => ({ kind: 'brands', name })),
  ];
  const created = await createCatalogItems(companyId, actor, newItems);

  const batches = chunkByWrites(todo, writesForRow);
  let rowsDone = 0;
  const result: ImportResult = { created: 0, updated: 0 };
  for (const [index, chunk] of batches.entries()) {
    onProgress?.({ batch: index + 1, batches: batches.length, rowsDone, rowsTotal: todo.length });
    const batch = writeBatch(db);
    for (const row of chunk) {
      if (row.values)
        writeRow(batch, companyId, actor, row, withRealIds(row.values, created), existing);
    }
    try {
      await batch.commit();
    } catch (error) {
      throw rowsDone > 0 ? new PartialWriteError(rowsDone, todo.length, error) : error;
    }
    for (const row of chunk) {
      if (row.action === 'create') result.created += 1;
      else result.updated += 1;
    }
    rowsDone += chunk.length;
  }
  onProgress?.({
    batch: batches.length,
    batches: batches.length,
    rowsDone,
    rowsTotal: todo.length,
  });
  return result;
}
