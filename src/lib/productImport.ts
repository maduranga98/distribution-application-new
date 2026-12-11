/**
 * Excel import of products (products.xlsx): column mapping, row-level
 * validation and the plan of what a commit will create or update. Pure;
 * reading the file and writing to Firestore live elsewhere.
 *
 * Rows are matched to existing products by code. On an update a blank cell
 * keeps the stored value and a filled cell replaces it, so a sheet can carry
 * only the columns being changed (for example Code plus the new prices).
 * Category and brand are matched by name; one that does not exist yet is
 * created by the commit. Prices are rupees in the sheet and cents in the app.
 */

import { cellText } from './distributorImport';
import { isMessageKey, t, type MessageKey, type MessageParams } from './i18n';
import { toCents } from './money';
import { PRICE_FIELDS } from './pricing';
import { nameKey, type CatalogItem } from './catalog';
import {
  changedPriceFields,
  emptyProductValues,
  pricesOf,
  productSchema,
  storedChanges,
  toFormValues,
  toStoredFields,
  type Product,
  type ProductFormValues,
} from './products';
import { BASE_UNITS, type BaseUnit } from './units';

export const IMPORT_FIELDS = [
  'code',
  'name',
  'nameSi',
  'category',
  'brand',
  'baseUnit',
  'packSize',
  'barcode',
  'cost',
  'companyPrice',
  'distributorPrice',
  'mrp',
  'vatApplicable',
  'reorderLevel',
  'active',
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

/** Column headings of products.xlsx. Part of the file format, so not translated. */
export const IMPORT_HEADERS: Record<ImportField, string> = {
  code: 'Code',
  name: 'Name',
  nameSi: 'Sinhala name',
  category: 'Category',
  brand: 'Brand',
  baseUnit: 'Base unit',
  packSize: 'Pack size',
  barcode: 'Barcode',
  cost: 'Cost (LKR)',
  companyPrice: 'Company price (LKR)',
  distributorPrice: 'Distributor price (LKR)',
  mrp: 'MRP (LKR)',
  vatApplicable: 'VAT applicable',
  reorderLevel: 'Reorder level (base units)',
  active: 'Active',
};

/** Columns every sheet must have. */
export const REQUIRED_COLUMNS: readonly ImportField[] = ['code'];

const EXTRA_ALIASES: Partial<Record<ImportField, readonly string[]>> = {
  name: ['productname', 'description'],
  nameSi: ['sinhala', 'sinhalaname'],
  baseUnit: ['unit', 'uom'],
  packSize: ['unitspercase', 'casesize', 'pack'],
  cost: ['costlkr', 'costprice'],
  companyPrice: ['companypricelkr', 'pricetodistributor'],
  distributorPrice: ['distributorpricelkr', 'pricetoshop'],
  mrp: ['mrplkr', 'retailprice'],
  vatApplicable: ['vat'],
  reorderLevel: ['reorder', 'reorderlevelbaseunits'],
};

export const MAX_IMPORT_ROWS = 5000;
/** Firestore allows 500 writes per batch; stay safely below it. */
export const BATCH_WRITE_LIMIT = 400;

function normalizeHeader(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const HEADER_LOOKUP: ReadonlyMap<string, ImportField> = new Map(
  IMPORT_FIELDS.flatMap((field) => {
    const names = [field, IMPORT_HEADERS[field], ...(EXTRA_ALIASES[field] ?? [])];
    return names.map((name): [string, ImportField] => [normalizeHeader(name), field]);
  }),
);

// ----------------------------------------------------------------- reading

export type ImportRow = {
  /** The row number as shown in the spreadsheet (the heading row is 1). */
  rowNumber: number;
  cells: Record<ImportField, string>;
};

export type ReadResult =
  | { ok: true; rows: ImportRow[] }
  | { ok: false; reason: 'empty' | 'missingColumns' | 'tooManyRows'; missing: ImportField[] };

function blankCells(): Record<ImportField, string> {
  return Object.fromEntries(IMPORT_FIELDS.map((field) => [field, ''])) as Record<
    ImportField,
    string
  >;
}

/**
 * Turns the first sheet (rows of cells) into import rows. The first non-empty
 * row is the heading row; headings may be in any order and are matched
 * ignoring case and punctuation. Blank rows are skipped.
 */
export function readImportMatrix(matrix: readonly (readonly unknown[])[]): ReadResult {
  const headerIndex = matrix.findIndex((row) => row.some((cell) => cellText(cell) !== ''));
  const headerRow = headerIndex === -1 ? undefined : matrix[headerIndex];
  if (!headerRow) return { ok: false, reason: 'empty', missing: [] };

  const columns = new Map<number, ImportField>();
  headerRow.forEach((cell, index) => {
    const field = HEADER_LOOKUP.get(normalizeHeader(cellText(cell)));
    if (field && ![...columns.values()].includes(field)) columns.set(index, field);
  });
  const present = new Set(columns.values());
  const missing = REQUIRED_COLUMNS.filter((field) => !present.has(field));
  if (missing.length > 0) return { ok: false, reason: 'missingColumns', missing };

  const rows: ImportRow[] = [];
  for (let index = headerIndex + 1; index < matrix.length; index += 1) {
    const source = matrix[index] ?? [];
    const cells = blankCells();
    for (const [column, field] of columns) cells[field] = cellText(source[column]);
    if (IMPORT_FIELDS.every((field) => cells[field] === '')) continue;
    rows.push({ rowNumber: index + 1, cells });
  }
  if (rows.length > MAX_IMPORT_ROWS) return { ok: false, reason: 'tooManyRows', missing: [] };
  return { ok: true, rows };
}

// ---------------------------------------------------------------- template

export type SheetData = { name: string; rows: string[][] };

/** The sheets of products.xlsx: an empty "Products" sheet and a "How to fill" sheet. */
export function templateSheets(): SheetData[] {
  const guide: string[][] = [
    [t('products.import.guide.column'), t('products.import.guide.rules')],
    ...IMPORT_FIELDS.map((field) => [
      IMPORT_HEADERS[field],
      t(`products.import.guide.${field}` as MessageKey),
    ]),
    [],
    [t('products.import.guide.updates'), ''],
  ];
  return [
    { name: 'Products', rows: [IMPORT_FIELDS.map((field) => IMPORT_HEADERS[field])] },
    { name: t('products.import.guide.sheet'), rows: guide },
  ];
}

// ---------------------------------------------------------------- planning

export type ImportIssue = {
  field: ImportField | 'row';
  key: MessageKey;
  params?: MessageParams;
};

export type ImportAction = 'create' | 'update' | 'unchanged' | 'error';

export type ImportPlanRow = {
  rowNumber: number;
  code: string;
  name: string;
  action: ImportAction;
  issues: ImportIssue[];
  /**
   * The validated values to store; null for rows with errors. A category or
   * brand that does not exist yet carries a placeholder id (see isPendingId).
   */
  values: ProductFormValues | null;
  /** The product being updated, for update and unchanged rows. */
  existingId: string | null;
  /** Fields that differ from the stored product, for update rows. */
  changedFields: ImportField[];
  /** Whether a price differs (or the product is new), so a price history entry is written. */
  priceChanged: boolean;
};

export type ImportCounts = Record<ImportAction, number>;

export type ImportPlan = {
  rows: ImportPlanRow[];
  counts: ImportCounts;
  /** Names of categories and brands the commit will create, from the rows it will write. */
  newCategories: string[];
  newBrands: string[];
};

export type PlanContext = {
  products: readonly Product[];
  categories: readonly CatalogItem[];
  brands: readonly CatalogItem[];
};

const PENDING_PREFIX = 'pending:';

/** A stand-in id for a category or brand the commit has yet to create. */
export function pendingId(kind: 'category' | 'brand', name: string): string {
  return `${PENDING_PREFIX}${kind}:${nameKey(name)}`;
}

export function isPendingId(id: string): boolean {
  return id.startsWith(PENDING_PREFIX);
}

function isImportField(value: unknown): value is ImportField {
  return typeof value === 'string' && (IMPORT_FIELDS as readonly string[]).includes(value);
}

function parseYesNo(text: string): boolean | null | undefined {
  const value = text.toLowerCase();
  if (value === '') return undefined;
  if (['yes', 'y', 'true', '1', 'active'].includes(value)) return true;
  if (['no', 'n', 'false', '0', 'inactive'].includes(value)) return false;
  return null;
}

const UNIT_ALIASES: Record<string, BaseUnit> = {
  pcs: 'pcs',
  pc: 'pcs',
  piece: 'pcs',
  pieces: 'pcs',
  unit: 'pcs',
  units: 'pcs',
  pack: 'pack',
  packs: 'pack',
  packet: 'pack',
  bottle: 'bottle',
  bottles: 'bottle',
  btl: 'bottle',
  can: 'can',
  cans: 'can',
  box: 'box',
  boxes: 'box',
  kg: 'kg',
  kgs: 'kg',
  g: 'g',
  gram: 'g',
  grams: 'g',
  l: 'l',
  litre: 'l',
  liter: 'l',
  litres: 'l',
  liters: 'l',
  ml: 'ml',
};

/** A unit name from a sheet ("PCS", "Litre", "ml") as a base unit, or null. */
export function parseUnit(text: string): BaseUnit | null {
  const key = text.trim().toLowerCase();
  const direct = (BASE_UNITS as readonly string[]).includes(key) ? (key as BaseUnit) : null;
  return direct ?? UNIT_ALIASES[key] ?? null;
}

function parseWholeNumber(text: string): number | null {
  return /^\d{1,9}$/.test(text.trim()) ? Number(text.trim()) : null;
}

type Lookup = { categories: Map<string, CatalogItem>; brands: Map<string, CatalogItem> };

type Candidate = {
  values: ProductFormValues;
  issues: ImportIssue[];
  /** Names (as typed) of a category or brand to create. */
  newCategory: string | null;
  newBrand: string | null;
};

/** Overlays the non-blank cells of a row onto a base record, collecting cell-level problems. */
function applyCells(
  base: ProductFormValues,
  cells: Record<ImportField, string>,
  lookup: Lookup,
  isNew: boolean,
): Candidate {
  const values: ProductFormValues = { ...base };
  const issues: ImportIssue[] = [];
  let newCategory: string | null = null;
  let newBrand: string | null = null;

  values.code = cells.code.toUpperCase();
  for (const field of ['name', 'nameSi', 'barcode'] as const) {
    if (cells[field] !== '') values[field] = cells[field];
  }

  if (cells.category !== '') {
    const found = lookup.categories.get(nameKey(cells.category));
    if (found) {
      values.categoryId = found.id;
      if (!found.active) issues.push({ field: 'category', key: 'products.import.error.inactive' });
    } else {
      values.categoryId = pendingId('category', cells.category);
      newCategory = cells.category;
    }
  }
  if (cells.brand !== '') {
    const found = lookup.brands.get(nameKey(cells.brand));
    if (found) {
      values.brandId = found.id;
      if (!found.active) issues.push({ field: 'brand', key: 'products.import.error.inactive' });
    } else {
      values.brandId = pendingId('brand', cells.brand);
      newBrand = cells.brand;
    }
  }

  if (cells.baseUnit !== '') {
    const unit = parseUnit(cells.baseUnit);
    if (unit) values.baseUnit = unit;
    else issues.push({ field: 'baseUnit', key: 'products.import.error.unit' });
  }

  for (const field of ['packSize', 'reorderLevel'] as const) {
    if (cells[field] === '') continue;
    const parsed = parseWholeNumber(cells[field]);
    if (parsed === null) issues.push({ field, key: 'products.error.integer' });
    else values[field] = parsed;
  }

  for (const field of PRICE_FIELDS) {
    if (cells[field] === '') {
      // A new product needs its three selling prices; cost may stay blank.
      if (isNew && field !== 'cost') {
        issues.push({ field, key: 'products.import.error.priceRequired' });
      }
      continue;
    }
    try {
      values[field] = toCents(cells[field]);
    } catch {
      issues.push({ field, key: 'products.error.number' });
    }
  }

  for (const field of ['vatApplicable', 'active'] as const) {
    const parsed = parseYesNo(cells[field]);
    if (parsed === null) issues.push({ field, key: 'products.import.error.yesNo' });
    else if (parsed !== undefined) values[field] = parsed;
  }

  return { values, issues, newCategory, newBrand };
}

const FIELD_OF_KEY: Record<keyof ProductFormValues, ImportField> = {
  code: 'code',
  name: 'name',
  nameSi: 'nameSi',
  categoryId: 'category',
  brandId: 'brand',
  baseUnit: 'baseUnit',
  packSize: 'packSize',
  barcode: 'barcode',
  cost: 'cost',
  companyPrice: 'companyPrice',
  distributorPrice: 'distributorPrice',
  mrp: 'mrp',
  vatApplicable: 'vatApplicable',
  reorderLevel: 'reorderLevel',
  active: 'active',
};

function changedFieldsOf(before: ProductFormValues, after: ProductFormValues): ImportField[] {
  const changes = storedChanges(toStoredFields(before), toStoredFields(after));
  return (Object.keys(changes.new) as (keyof ProductFormValues)[]).map((key) => FIELD_OF_KEY[key]);
}

/**
 * Validates every row and works out what a commit would do. Existing products
 * are matched by code, case-insensitively. A code used twice in the file is an
 * error, as is a barcode used twice in the file or by a different product.
 */
export function planImport(rows: readonly ImportRow[], context: PlanContext): ImportPlan {
  const byCode = new Map(context.products.map((item) => [item.code.toUpperCase(), item]));
  const lookup: Lookup = {
    categories: new Map(context.categories.map((item) => [nameKey(item.name), item])),
    brands: new Map(context.brands.map((item) => [nameKey(item.name), item])),
  };
  const seenCodes = new Map<string, number>();
  const seenBarcodes = new Map<string, { code: string; row: number }>();
  const plan: ImportPlanRow[] = [];
  const newCategories = new Map<string, string>();
  const newBrands = new Map<string, string>();

  for (const row of rows) {
    const code = row.cells.code.toUpperCase();
    const current = byCode.get(code) ?? null;
    const issues: ImportIssue[] = [];

    const base = current ? toFormValues(current) : { ...emptyProductValues(), code };
    const candidate = applyCells(base, row.cells, lookup, current === null);
    issues.push(...candidate.issues);

    const firstRow = seenCodes.get(code);
    if (code !== '' && firstRow !== undefined) {
      issues.push({
        field: 'code',
        key: 'products.import.error.duplicateCode',
        params: { row: firstRow },
      });
    } else if (code !== '') {
      seenCodes.set(code, row.rowNumber);
    }

    const parsed = productSchema.safeParse(candidate.values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        const mapped =
          typeof field === 'string' ? FIELD_OF_KEY[field as keyof ProductFormValues] : undefined;
        issues.push({
          field: isImportField(mapped) ? mapped : 'row',
          key: isMessageKey(issue.message) ? issue.message : 'error.generic',
        });
      }
    }

    if (parsed.success && parsed.data.barcode !== '') {
      const barcode = parsed.data.barcode;
      const clash = context.products.find(
        (item) => item.barcode === barcode && item.id !== current?.id,
      );
      const earlier = seenBarcodes.get(barcode);
      if (clash) {
        issues.push({
          field: 'barcode',
          key: 'products.import.error.barcodeUsed',
          params: { code: clash.code },
        });
      } else if (earlier && earlier.code !== code) {
        issues.push({
          field: 'barcode',
          key: 'products.import.error.duplicateBarcode',
          params: { row: earlier.row },
        });
      } else if (!earlier) {
        seenBarcodes.set(barcode, { code, row: row.rowNumber });
      }
    }

    if (issues.length > 0 || !parsed.success) {
      plan.push({
        rowNumber: row.rowNumber,
        code,
        name: row.cells.name || current?.name || '',
        action: 'error',
        issues,
        values: null,
        existingId: current?.id ?? null,
        changedFields: [],
        priceChanged: false,
      });
      continue;
    }

    const changed = current ? changedFieldsOf(toFormValues(current), parsed.data) : [];
    const action: ImportAction = !current ? 'create' : changed.length > 0 ? 'update' : 'unchanged';
    if (action !== 'unchanged') {
      // The first spelling seen names the new category or brand.
      if (candidate.newCategory && !newCategories.has(nameKey(candidate.newCategory))) {
        newCategories.set(nameKey(candidate.newCategory), candidate.newCategory);
      }
      if (candidate.newBrand && !newBrands.has(nameKey(candidate.newBrand))) {
        newBrands.set(nameKey(candidate.newBrand), candidate.newBrand);
      }
    }
    plan.push({
      rowNumber: row.rowNumber,
      code: parsed.data.code,
      name: parsed.data.name,
      action,
      issues: [],
      values: parsed.data,
      existingId: current?.id ?? null,
      changedFields: changed,
      priceChanged:
        !current || changedPriceFields(pricesOf(current), pricesOf(parsed.data)).length > 0,
    });
  }

  const counts: ImportCounts = { create: 0, update: 0, unchanged: 0, error: 0 };
  for (const row of plan) counts[row.action] += 1;
  return {
    rows: plan,
    counts,
    newCategories: [...newCategories.values()],
    newBrands: [...newBrands.values()],
  };
}

/** Rows a commit will write. */
export function committableRows(plan: ImportPlan): ImportPlanRow[] {
  return plan.rows.filter((row) => row.action === 'create' || row.action === 'update');
}

/** Writes a row needs: the product, its audit entry, and a price history entry if prices changed. */
export function writesForRow(row: ImportPlanRow): number {
  return row.priceChanged ? 3 : 2;
}

/**
 * Splits items into batches whose writes total at most `limit` (default 400,
 * below Firestore's 500). An item whose own writes exceed the limit still gets
 * a batch of its own.
 */
export function chunkByWrites<T>(
  items: readonly T[],
  writesOf: (item: T) => number,
  limit: number = BATCH_WRITE_LIMIT,
): T[][] {
  const batches: T[][] = [];
  let current: T[] = [];
  let used = 0;
  for (const item of items) {
    const writes = writesOf(item);
    if (current.length > 0 && used + writes > limit) {
      batches.push(current);
      current = [];
      used = 0;
    }
    current.push(item);
    used += writes;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}
