/**
 * Excel import of opening stock (opening.xlsx): store code, product code, qty.
 * Pure: reading the file and writing to Firestore live elsewhere.
 *
 * Quantities are whole base units. A store and product pair may be opened only
 * once: a pair that already has an opening movement is an error, so importing
 * the same file twice cannot double the stock. Later corrections are
 * adjustments.
 */

import { cellText } from './distributorImport';
import { t, type MessageKey, type MessageParams } from './i18n';
import { storeLocation } from './stockLocations';
import type { Product } from './products';
import type { Store } from './stores';
import { MAX_QUANTITY } from './units';

export const OPENING_FIELDS = ['storeCode', 'productCode', 'qty'] as const;
export type OpeningField = (typeof OPENING_FIELDS)[number];

/** Column headings of opening.xlsx. Part of the file format, so not translated. */
export const OPENING_HEADERS: Record<OpeningField, string> = {
  storeCode: 'Store code',
  productCode: 'Product code',
  qty: 'Qty',
};

const ALIASES: Record<OpeningField, readonly string[]> = {
  storeCode: ['store', 'storecode', 'storecodes'],
  productCode: ['product', 'productcode', 'sku', 'itemcode'],
  qty: ['quantity', 'qtybaseunits', 'openingqty', 'units'],
};

export const MAX_OPENING_ROWS = 5000;

function normalizeHeader(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const HEADER_LOOKUP: ReadonlyMap<string, OpeningField> = new Map(
  OPENING_FIELDS.flatMap((field) =>
    [field, OPENING_HEADERS[field], ...ALIASES[field]].map((name): [string, OpeningField] => [
      normalizeHeader(name),
      field,
    ]),
  ),
);

export type OpeningRow = {
  /** The row number as shown in the spreadsheet (the heading row is 1). */
  rowNumber: number;
  cells: Record<OpeningField, string>;
};

export type OpeningReadResult =
  | { ok: true; rows: OpeningRow[] }
  | { ok: false; reason: 'empty' | 'missingColumns' | 'tooManyRows'; missing: OpeningField[] };

/** Turns the first sheet into rows. The first non-empty row is the heading row; blank rows are skipped. */
export function readOpeningMatrix(matrix: readonly (readonly unknown[])[]): OpeningReadResult {
  const headerIndex = matrix.findIndex((row) => row.some((cell) => cellText(cell) !== ''));
  const headerRow = headerIndex === -1 ? undefined : matrix[headerIndex];
  if (!headerRow) return { ok: false, reason: 'empty', missing: [] };

  const columns = new Map<number, OpeningField>();
  headerRow.forEach((cell, index) => {
    const field = HEADER_LOOKUP.get(normalizeHeader(cellText(cell)));
    if (field && ![...columns.values()].includes(field)) columns.set(index, field);
  });
  const present = new Set(columns.values());
  const missing = OPENING_FIELDS.filter((field) => !present.has(field));
  if (missing.length > 0) return { ok: false, reason: 'missingColumns', missing };

  const rows: OpeningRow[] = [];
  for (let index = headerIndex + 1; index < matrix.length; index += 1) {
    const source = matrix[index] ?? [];
    const cells: Record<OpeningField, string> = { storeCode: '', productCode: '', qty: '' };
    for (const [column, field] of columns) cells[field] = cellText(source[column]);
    if (OPENING_FIELDS.every((field) => cells[field] === '')) continue;
    rows.push({ rowNumber: index + 1, cells });
  }
  if (rows.length > MAX_OPENING_ROWS) return { ok: false, reason: 'tooManyRows', missing: [] };
  return { ok: true, rows };
}

export type SheetData = { name: string; rows: string[][] };

/** The sheets of opening.xlsx: an empty "Opening" sheet with one example row, and a guide. */
export function openingTemplateSheets(): SheetData[] {
  return [
    {
      name: 'Opening',
      rows: [OPENING_FIELDS.map((field) => OPENING_HEADERS[field]), ['MAIN', 'TEA-001', '240']],
    },
    {
      name: t('stock.opening.guide.sheet'),
      rows: [
        [t('stock.opening.guide.column'), t('stock.opening.guide.rules')],
        ...OPENING_FIELDS.map((field) => [
          OPENING_HEADERS[field],
          t(`stock.opening.guide.${field}` as MessageKey),
        ]),
        [],
        [t('stock.opening.guide.once'), ''],
      ],
    },
  ];
}

export type OpeningIssue = {
  field: OpeningField | 'row';
  key: MessageKey;
  params?: MessageParams;
};

export type OpeningPlanRow = {
  rowNumber: number;
  storeCode: string;
  productCode: string;
  qty: number;
  issues: OpeningIssue[];
  /** Set for valid rows. */
  storeId: string | null;
  productId: string | null;
};

export type OpeningPlan = {
  rows: OpeningPlanRow[];
  valid: number;
  errors: number;
  /** Total base units across the valid rows. */
  totalQty: number;
};

export type OpeningContext = {
  stores: readonly Store[];
  products: readonly Product[];
  /** `${location}|${productId}` of every opening movement already posted. */
  alreadyOpened: ReadonlySet<string>;
};

export function openedKey(location: string, productId: string): string {
  return `${location}|${productId}`;
}

function parseQty(text: string): number | null {
  const cleaned = text.replace(/,/g, '').trim();
  if (!/^\d{1,10}$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return value >= 1 && value <= MAX_QUANTITY ? value : null;
}

/** Validates every row and says which will be posted. */
export function planOpening(rows: readonly OpeningRow[], context: OpeningContext): OpeningPlan {
  const stores = new Map(context.stores.map((store) => [store.code.toUpperCase(), store]));
  const products = new Map(
    context.products.map((product) => [product.code.toUpperCase(), product]),
  );
  const seen = new Map<string, number>();
  const plan: OpeningPlanRow[] = [];

  for (const row of rows) {
    const storeCode = row.cells.storeCode.toUpperCase();
    const productCode = row.cells.productCode.toUpperCase();
    const issues: OpeningIssue[] = [];

    const store = storeCode === '' ? undefined : stores.get(storeCode);
    const product = productCode === '' ? undefined : products.get(productCode);
    if (storeCode === '') issues.push({ field: 'storeCode', key: 'stock.error.required' });
    else if (!store) issues.push({ field: 'storeCode', key: 'stock.opening.error.noStore' });
    else if (!store.active)
      issues.push({ field: 'storeCode', key: 'stock.opening.error.storeInactive' });

    if (productCode === '') issues.push({ field: 'productCode', key: 'stock.error.required' });
    else if (!product) issues.push({ field: 'productCode', key: 'stock.opening.error.noProduct' });
    else if (!product.active) {
      issues.push({ field: 'productCode', key: 'stock.opening.error.productInactive' });
    }

    const qty = parseQty(row.cells.qty);
    if (qty === null) issues.push({ field: 'qty', key: 'stock.opening.error.qty' });

    if (store && product) {
      const key = openedKey(storeLocation(store.id), product.id);
      const first = seen.get(key);
      if (first !== undefined) {
        issues.push({ field: 'row', key: 'stock.opening.error.duplicate', params: { row: first } });
      } else {
        seen.set(key, row.rowNumber);
      }
      if (context.alreadyOpened.has(key)) {
        issues.push({ field: 'row', key: 'stock.opening.error.alreadyOpened' });
      }
    }

    plan.push({
      rowNumber: row.rowNumber,
      storeCode,
      productCode,
      qty: qty ?? 0,
      issues,
      storeId: issues.length === 0 && store ? store.id : null,
      productId: issues.length === 0 && product ? product.id : null,
    });
  }

  const valid = plan.filter((row) => row.issues.length === 0);
  return {
    rows: plan,
    valid: valid.length,
    errors: plan.length - valid.length,
    totalQty: valid.reduce((sum, row) => sum + row.qty, 0),
  };
}

/** The rows a commit will post. */
export function committableOpening(plan: OpeningPlan): OpeningPlanRow[] {
  return plan.rows.filter(
    (row) => row.issues.length === 0 && row.storeId !== null && row.productId !== null,
  );
}
