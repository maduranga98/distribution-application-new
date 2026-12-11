/**
 * Excel import of distributors: column mapping, row-level validation and the
 * plan of what a commit will create or update. Pure; reading the file and
 * writing to Firestore live elsewhere.
 *
 * Rows are matched to existing distributors by code. On an update, a blank cell
 * keeps the stored value and a filled cell replaces it, so a sheet can carry
 * only the columns being changed. Import never deactivates a distributor:
 * deactivation has checks (open orders, balance) that live on the detail page.
 */

import { t, isMessageKey, type MessageKey, type MessageParams } from './i18n';
import {
  distributorSchema,
  emptyDistributorValues,
  parseLkMobile,
  toFormValues,
  toLocalMobile,
  toStoredFields,
  type Distributor,
  type DistributorFormValues,
} from './distributors';
import { toCents } from './money';

export const IMPORT_FIELDS = [
  'code',
  'name',
  'ownerName',
  'phone',
  'smsNumber',
  'email',
  'address',
  'area',
  'vatNumber',
  'creditLimit',
  'tradeDiscountPercent',
  'paymentTermsDays',
  'notes',
  'active',
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

/** Column headings of distributors.xlsx. Part of the file format, so not translated. */
export const IMPORT_HEADERS: Record<ImportField, string> = {
  code: 'Code',
  name: 'Name',
  ownerName: 'Owner name',
  phone: 'Phone',
  smsNumber: 'SMS number',
  email: 'Email',
  address: 'Address',
  area: 'Area',
  vatNumber: 'VAT number',
  creditLimit: 'Credit limit (LKR)',
  tradeDiscountPercent: 'Trade discount (%)',
  paymentTermsDays: 'Payment terms (days)',
  notes: 'Notes',
  active: 'Active',
};

/** Columns every sheet must have. */
export const REQUIRED_COLUMNS: readonly ImportField[] = ['code', 'name', 'ownerName', 'phone'];

const EXTRA_ALIASES: Partial<Record<ImportField, readonly string[]>> = {
  ownerName: ['owner'],
  phone: ['mobile', 'phonenumber'],
  smsNumber: ['sms', 'smsphone'],
  area: ['region'],
  vatNumber: ['vat', 'vatno', 'vatregno'],
  creditLimit: ['creditlimitrs'],
  tradeDiscountPercent: ['discount', 'tradediscount'],
  paymentTermsDays: ['paymentterms', 'terms'],
};

export const MAX_IMPORT_ROWS = 2000;
/** Firestore allows 500 writes per batch; stay safely below it. */
export const BATCH_WRITE_LIMIT = 400;
/** Each imported row writes the distributor and one audit entry. */
export const WRITES_PER_ROW = 2;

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

/** A spreadsheet cell as trimmed text. Dates and other objects are not supported. */
export function cellText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return '';
}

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

/** The sheets of distributors.xlsx: an empty "Distributors" sheet and a "How to fill" sheet. */
export function templateSheets(): SheetData[] {
  const guide: string[][] = [
    [t('distributors.import.guide.column'), t('distributors.import.guide.rules')],
    ...IMPORT_FIELDS.map((field) => [
      IMPORT_HEADERS[field],
      t(`distributors.import.guide.${field}` as MessageKey),
    ]),
    [],
    [t('distributors.import.guide.updates'), ''],
  ];
  return [
    { name: 'Distributors', rows: [IMPORT_FIELDS.map((field) => IMPORT_HEADERS[field])] },
    { name: t('distributors.import.guide.sheet'), rows: guide },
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
  /** The validated values to store; null for rows with errors. */
  values: DistributorFormValues | null;
  /** The distributor being updated, for update and unchanged rows. */
  existingId: string | null;
  /** Fields that differ from the stored distributor, for update rows. */
  changedFields: ImportField[];
};

export type ImportCounts = Record<ImportAction, number>;

export type ImportPlan = { rows: ImportPlanRow[]; counts: ImportCounts };

export type ImportDefaults = { paymentTermsDays: number };

function isImportField(value: unknown): value is ImportField {
  return typeof value === 'string' && (IMPORT_FIELDS as readonly string[]).includes(value);
}

function parseActive(text: string): boolean | null | undefined {
  const value = text.toLowerCase();
  if (value === '') return undefined;
  if (['yes', 'y', 'true', '1', 'active'].includes(value)) return true;
  if (['no', 'n', 'false', '0', 'inactive'].includes(value)) return false;
  return null;
}

function parseWholeNumber(text: string): number | null {
  const cleaned = text.replace(/%$/, '').trim();
  return /^\d{1,9}$/.test(cleaned) ? Number(cleaned) : null;
}

type Candidate = { values: DistributorFormValues; issues: ImportIssue[] };

/** Overlays the non-blank cells of a row onto a base record, collecting cell-level problems. */
function applyCells(base: DistributorFormValues, cells: Record<ImportField, string>): Candidate {
  const values: DistributorFormValues = { ...base };
  const issues: ImportIssue[] = [];

  for (const field of [
    'name',
    'ownerName',
    'email',
    'address',
    'area',
    'vatNumber',
    'notes',
  ] as const) {
    if (cells[field] !== '') values[field] = cells[field];
  }
  values.code = cells.code.toUpperCase();

  for (const field of ['phone', 'smsNumber'] as const) {
    const text = cells[field];
    if (text === '') continue;
    const parsed = parseLkMobile(text, true);
    // Invalid numbers are kept as typed so the schema reports them.
    values[field] = parsed ? toLocalMobile(parsed) : text;
  }

  if (cells.creditLimit !== '') {
    try {
      values.creditLimit = toCents(cells.creditLimit);
    } catch {
      issues.push({ field: 'creditLimit', key: 'distributors.error.number' });
    }
  }
  for (const field of ['tradeDiscountPercent', 'paymentTermsDays'] as const) {
    if (cells[field] === '') continue;
    const parsed = parseWholeNumber(cells[field]);
    if (parsed === null) issues.push({ field, key: 'distributors.error.integer' });
    else values[field] = parsed;
  }

  const active = parseActive(cells.active);
  if (active === null) issues.push({ field: 'active', key: 'distributors.import.error.active' });
  else if (active !== undefined) values.active = active;

  return { values, issues };
}

function changedFieldsOf(
  before: DistributorFormValues,
  after: DistributorFormValues,
): ImportField[] {
  return IMPORT_FIELDS.filter((field) => before[field] !== after[field]);
}

/**
 * Validates every row and works out what a commit would do. Existing
 * distributors are matched by code, case-insensitively. A code or phone number
 * used twice in the file, or by a different stored distributor, is an error.
 */
export function planImport(
  rows: readonly ImportRow[],
  existing: readonly Distributor[],
  defaults: ImportDefaults,
): ImportPlan {
  const byCode = new Map(existing.map((item) => [item.code.toUpperCase(), item]));
  const seenCodes = new Map<string, number>();
  const seenPhones = new Map<string, { code: string; row: number }>();
  const plan: ImportPlanRow[] = [];

  for (const row of rows) {
    const code = row.cells.code.toUpperCase();
    const current = byCode.get(code) ?? null;
    const issues: ImportIssue[] = [];

    const base = current
      ? toFormValues(current)
      : { ...emptyDistributorValues(defaults.paymentTermsDays), code };
    const candidate = applyCells(base, row.cells);
    issues.push(...candidate.issues);

    const firstRow = seenCodes.get(code);
    if (code !== '' && firstRow !== undefined) {
      issues.push({
        field: 'code',
        key: 'distributors.import.error.duplicateCode',
        params: { row: firstRow },
      });
    } else if (code !== '') {
      seenCodes.set(code, row.rowNumber);
    }

    const parsed = distributorSchema.safeParse(candidate.values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        issues.push({
          field: isImportField(field) ? field : 'row',
          key: isMessageKey(issue.message) ? issue.message : 'error.generic',
        });
      }
    }

    if (parsed.success) {
      const stored = toStoredFields(parsed.data);
      const clash = existing.find((item) => item.phone === stored.phone && item.id !== current?.id);
      const earlier = seenPhones.get(stored.phone);
      if (clash) {
        issues.push({
          field: 'phone',
          key: 'distributors.import.error.phoneUsed',
          params: { code: clash.code },
        });
      } else if (earlier && earlier.code !== code) {
        issues.push({
          field: 'phone',
          key: 'distributors.import.error.duplicatePhone',
          params: { row: earlier.row },
        });
      } else if (!earlier) {
        seenPhones.set(stored.phone, { code, row: row.rowNumber });
      }
      if (current && current.active && !stored.active) {
        issues.push({ field: 'active', key: 'distributors.import.error.deactivate' });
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
      });
      continue;
    }

    const changed = current ? changedFieldsOf(toFormValues(current), parsed.data) : [];
    plan.push({
      rowNumber: row.rowNumber,
      code: parsed.data.code,
      name: parsed.data.name,
      action: !current ? 'create' : changed.length > 0 ? 'update' : 'unchanged',
      issues: [],
      values: parsed.data,
      existingId: current?.id ?? null,
      changedFields: changed,
    });
  }

  const counts: ImportCounts = { create: 0, update: 0, unchanged: 0, error: 0 };
  for (const row of plan) counts[row.action] += 1;
  return { rows: plan, counts };
}

/** Rows a commit will write. */
export function committableRows(plan: ImportPlan): ImportPlanRow[] {
  return plan.rows.filter((row) => row.action === 'create' || row.action === 'update');
}

/** Splits items into batches of at most `BATCH_WRITE_LIMIT` writes. */
export function chunkByWrites<T>(
  items: readonly T[],
  writesPerItem = WRITES_PER_ROW,
  limit = BATCH_WRITE_LIMIT,
): T[][] {
  const perBatch = Math.max(1, Math.floor(limit / writesPerItem));
  const batches: T[][] = [];
  for (let index = 0; index < items.length; index += perBatch) {
    batches.push(items.slice(index, index + perBatch));
  }
  return batches;
}
