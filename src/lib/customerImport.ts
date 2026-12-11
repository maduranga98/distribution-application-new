/**
 * Excel import of customers (customers.xlsx): column mapping, resolving route
 * and rep codes to ids, row-level validation and the plan of what a commit will
 * create or update. Pure; reading the file and writing to Firestore live elsewhere.
 *
 * Rows are matched to the distributor's existing customers by code, so a
 * re-import updates them. On an update a blank cell keeps the stored value and
 * a filled cell replaces it. The optional opening balance becomes a
 * balanceAdjustments document of type 'opening'; it is written only for a
 * customer that has none yet (a different amount for one that does is an error).
 */

import { cellText } from './distributorImport';
import { isMessageKey, t, type MessageKey, type MessageParams } from './i18n';
import {
  customerSchema,
  emptyCustomerValues,
  isCustomerType,
  parseLkPhone,
  storedFieldsOf,
  toFormValues,
  toLocalPhone,
  type Customer,
  type CustomerFormValues,
  type CustomerType,
} from './customers';
import { toCents } from './money';
import type { PriceList } from './priceLists';
import type { Route } from './routes';
import type { TeamUser } from './teamUsers';

export const IMPORT_FIELDS = [
  'code',
  'name',
  'ownerName',
  'phone',
  'phone2',
  'address',
  'area',
  'routeCode',
  'repCode',
  'priceList',
  'creditLimit',
  'creditDays',
  'customerType',
  'latitude',
  'longitude',
  'notes',
  'active',
  'openingBalance',
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

/** Column headings of customers.xlsx. Part of the file format, so not translated. */
export const IMPORT_HEADERS: Record<ImportField, string> = {
  code: 'Code',
  name: 'Shop name',
  ownerName: 'Owner',
  phone: 'Phone',
  phone2: 'Phone 2',
  address: 'Address',
  area: 'Area',
  routeCode: 'Route code',
  repCode: 'Rep code',
  priceList: 'Price list',
  creditLimit: 'Credit limit (LKR)',
  creditDays: 'Credit days',
  customerType: 'Type',
  latitude: 'Latitude',
  longitude: 'Longitude',
  notes: 'Notes',
  active: 'Active',
  openingBalance: 'Opening balance (LKR)',
};

/** Columns every sheet must have. */
export const REQUIRED_COLUMNS: readonly ImportField[] = ['code', 'name', 'phone'];

const EXTRA_ALIASES: Partial<Record<ImportField, readonly string[]>> = {
  code: ['customercode', 'shopcode'],
  name: ['name', 'shop', 'customername'],
  ownerName: ['owner', 'ownername'],
  phone: ['mobile', 'phonenumber', 'phone1'],
  phone2: ['phone2', 'secondphone', 'mobile2'],
  routeCode: ['route'],
  repCode: ['rep'],
  priceList: ['pricelistname'],
  creditLimit: ['creditlimitrs'],
  customerType: ['customertype', 'category'],
  latitude: ['lat'],
  longitude: ['lng', 'lon', 'long'],
  openingBalance: ['opening', 'openingbalancerslkr'],
};

/** A distributor's whole book of shops fits in one file. */
export const MAX_IMPORT_ROWS = 5000;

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
 * row is the heading row; headings may be in any order and are matched ignoring
 * case and punctuation. Blank rows are skipped.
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

export type TemplateLookups = {
  routes: readonly Pick<Route, 'code' | 'name'>[];
  reps: readonly Pick<TeamUser, 'repCode' | 'displayName'>[];
  priceLists: readonly Pick<PriceList, 'name'>[];
};

/**
 * The sheets of customers.xlsx: an empty "Customers" sheet, a "How to fill"
 * sheet, and the route, rep and price list codes the distributor can use.
 */
export function templateSheets(lookups: TemplateLookups): SheetData[] {
  const guide: string[][] = [
    [t('customers.import.guide.column'), t('customers.import.guide.rules')],
    ...IMPORT_FIELDS.map((field) => [
      IMPORT_HEADERS[field],
      t(`customers.import.guide.${field}` as MessageKey),
    ]),
    [],
    [t('customers.import.guide.updates'), ''],
  ];
  return [
    { name: 'Customers', rows: [IMPORT_FIELDS.map((field) => IMPORT_HEADERS[field])] },
    { name: t('customers.import.guide.sheet'), rows: guide },
    {
      name: t('customers.import.codes.sheet'),
      rows: [
        [
          t('customers.import.codes.route'),
          t('customers.import.codes.routeName'),
          '',
          t('customers.import.codes.rep'),
          t('customers.import.codes.repName'),
          '',
          t('customers.import.codes.priceList'),
        ],
        ...Array.from(
          {
            length: Math.max(lookups.routes.length, lookups.reps.length, lookups.priceLists.length),
          },
          (_, index) => [
            lookups.routes[index]?.code ?? '',
            lookups.routes[index]?.name ?? '',
            '',
            lookups.reps[index]?.repCode ?? '',
            lookups.reps[index]?.displayName ?? '',
            '',
            lookups.priceLists[index]?.name ?? '',
          ],
        ),
      ],
    },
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
  values: CustomerFormValues | null;
  /** The customer being updated, for update and unchanged rows. */
  existingId: string | null;
  /** Fields that differ from the stored customer, for update rows. */
  changedFields: ImportField[];
  /** Opening balance (cents) to record for this row; null when none is to be written. */
  openingBalance: number | null;
};

export type ImportCounts = Record<ImportAction, number>;

export type ImportPlan = { rows: ImportPlanRow[]; counts: ImportCounts };

export type ImportContext = {
  /** The distributor the file is imported for; every row belongs to it. */
  distributorId: string;
  defaults: { creditDays: number };
  /** The routes of that distributor. */
  routes: readonly Pick<Route, 'id' | 'code' | 'active'>[];
  /** The reps of that distributor. */
  reps: readonly Pick<TeamUser, 'uid' | 'repCode' | 'active'>[];
  priceLists: readonly Pick<PriceList, 'id' | 'name'>[];
  /** Every customer of that distributor. */
  existing: readonly Customer[];
  /** Opening balance (cents) already recorded, by customer id. */
  openings: ReadonlyMap<string, number>;
};

function parseActive(text: string): boolean | null | undefined {
  const value = text.toLowerCase();
  if (value === '') return undefined;
  if (['yes', 'y', 'true', '1', 'active'].includes(value)) return true;
  if (['no', 'n', 'false', '0', 'inactive'].includes(value)) return false;
  return null;
}

function parseType(text: string): CustomerType | null {
  const value = text.toLowerCase();
  return isCustomerType(value) ? value : null;
}

function parseWholeNumber(text: string): number | null {
  return /^\d{1,9}$/.test(text.trim()) ? Number(text.trim()) : null;
}

/** A spreadsheet number such as 6.9271 stays as typed; a leading apostrophe or spaces are dropped. */
function coordinateText(text: string): string {
  return text.replace(/\s/g, '');
}

type Candidate = { values: CustomerFormValues; issues: ImportIssue[]; opening: number | null };

type Resolvers = {
  routeByCode: ReadonlyMap<string, string>;
  repByCode: ReadonlyMap<string, string>;
  priceListByName: ReadonlyMap<string, string>;
};

function buildResolvers(context: ImportContext): Resolvers {
  return {
    routeByCode: new Map(
      context.routes.filter((r) => r.active).map((r) => [r.code.toUpperCase(), r.id]),
    ),
    repByCode: new Map(
      context.reps.filter((r) => r.active).map((r) => [r.repCode.toUpperCase(), r.uid]),
    ),
    priceListByName: new Map(context.priceLists.map((p) => [p.name.trim().toLowerCase(), p.id])),
  };
}

/** Overlays the non-blank cells of a row onto a base record, collecting cell-level problems. */
function applyCells(
  base: CustomerFormValues,
  cells: Record<ImportField, string>,
  resolvers: Resolvers,
): Candidate {
  const values: CustomerFormValues = { ...base };
  const issues: ImportIssue[] = [];
  let opening: number | null = null;

  for (const field of ['name', 'ownerName', 'address', 'area', 'notes'] as const) {
    if (cells[field] !== '') values[field] = cells[field];
  }
  values.code = cells.code.toUpperCase();

  for (const field of ['phone', 'phone2'] as const) {
    const text = cells[field];
    if (text === '') continue;
    const parsed = parseLkPhone(text, true);
    // Invalid numbers are kept as typed so the schema reports them.
    values[field] = parsed ? toLocalPhone(parsed) : text;
  }

  if (cells.routeCode !== '') {
    const id = resolvers.routeByCode.get(cells.routeCode.toUpperCase());
    if (id) values.routeId = id;
    else {
      issues.push({
        field: 'routeCode',
        key: 'customers.import.error.unknownRoute',
        params: { code: cells.routeCode },
      });
    }
  }
  if (cells.repCode !== '') {
    const id = resolvers.repByCode.get(cells.repCode.toUpperCase());
    if (id) values.repId = id;
    else {
      issues.push({
        field: 'repCode',
        key: 'customers.import.error.unknownRep',
        params: { code: cells.repCode },
      });
    }
  }
  if (cells.priceList !== '') {
    const id = resolvers.priceListByName.get(cells.priceList.trim().toLowerCase());
    if (id) values.priceListId = id;
    else {
      issues.push({
        field: 'priceList',
        key: 'customers.import.error.unknownPriceList',
        params: { name: cells.priceList },
      });
    }
  }

  for (const field of ['creditLimit', 'openingBalance'] as const) {
    if (cells[field] === '') continue;
    try {
      const cents = toCents(cells[field]);
      if (field === 'creditLimit') values.creditLimit = cents;
      else opening = cents;
    } catch {
      issues.push({ field, key: 'customers.error.number' });
    }
  }
  if (cells.creditDays !== '') {
    const days = parseWholeNumber(cells.creditDays);
    if (days === null) issues.push({ field: 'creditDays', key: 'customers.error.integer' });
    else values.creditDays = days;
  }
  if (cells.customerType !== '') {
    const type = parseType(cells.customerType);
    if (type === null) issues.push({ field: 'customerType', key: 'customers.import.error.type' });
    else values.customerType = type;
  }
  if (cells.latitude !== '') values.latitude = coordinateText(cells.latitude);
  if (cells.longitude !== '') values.longitude = coordinateText(cells.longitude);

  const active = parseActive(cells.active);
  if (active === null) issues.push({ field: 'active', key: 'customers.import.error.active' });
  else if (active !== undefined) values.active = active;

  return { values, issues, opening };
}

const FIELD_OF_FORM: Record<keyof CustomerFormValues, ImportField> = {
  code: 'code',
  name: 'name',
  ownerName: 'ownerName',
  phone: 'phone',
  phone2: 'phone2',
  address: 'address',
  area: 'area',
  latitude: 'latitude',
  longitude: 'longitude',
  routeId: 'routeCode',
  repId: 'repCode',
  priceListId: 'priceList',
  creditLimit: 'creditLimit',
  creditDays: 'creditDays',
  customerType: 'customerType',
  notes: 'notes',
  active: 'active',
};

function isFormField(value: unknown): value is keyof CustomerFormValues {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(FIELD_OF_FORM, value);
}

function changedFieldsOf(before: CustomerFormValues, after: CustomerFormValues): ImportField[] {
  const changed = (Object.keys(FIELD_OF_FORM) as (keyof CustomerFormValues)[])
    .filter((key) => before[key] !== after[key])
    .map((key) => FIELD_OF_FORM[key]);
  return IMPORT_FIELDS.filter((field) => changed.includes(field));
}

/**
 * Validates every row and works out what a commit would do. Existing customers
 * are matched by code, case-insensitively. A code used twice in the file, a
 * route, rep or price list that does not exist, a bad phone number, or an
 * opening balance that conflicts with one already recorded is an error on that
 * row only; the other rows can still be imported.
 */
export function planImport(rows: readonly ImportRow[], context: ImportContext): ImportPlan {
  const byCode = new Map(context.existing.map((item) => [item.code.toUpperCase(), item]));
  const resolvers = buildResolvers(context);
  const seenCodes = new Map<string, number>();
  const plan: ImportPlanRow[] = [];

  for (const row of rows) {
    const code = row.cells.code.toUpperCase();
    const current = byCode.get(code) ?? null;
    const issues: ImportIssue[] = [];

    const base = current
      ? toFormValues(storedFieldsOf(current))
      : { ...emptyCustomerValues(context.defaults), code };
    const candidate = applyCells(base, row.cells, resolvers);
    issues.push(...candidate.issues);

    const firstRow = seenCodes.get(code);
    if (code !== '' && firstRow !== undefined) {
      issues.push({
        field: 'code',
        key: 'customers.import.error.duplicateCode',
        params: { row: firstRow },
      });
    } else if (code !== '') {
      seenCodes.set(code, row.rowNumber);
    }

    if (current && current.mergedInto !== '') {
      issues.push({ field: 'code', key: 'customers.import.error.merged' });
    }

    let opening: number | null = null;
    if (candidate.opening !== null && candidate.opening !== 0) {
      const recorded = current ? context.openings.get(current.id) : undefined;
      if (recorded === undefined) opening = candidate.opening;
      else if (recorded !== candidate.opening) {
        issues.push({ field: 'openingBalance', key: 'customers.import.error.openingExists' });
      }
    }

    const parsed = customerSchema.safeParse(candidate.values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        const mapped = isFormField(field) ? FIELD_OF_FORM[field] : 'row';
        issues.push({
          field: mapped,
          key: isMessageKey(issue.message) ? issue.message : 'error.generic',
        });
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
        openingBalance: null,
      });
      continue;
    }

    const changed = current ? changedFieldsOf(base, parsed.data) : [];
    const changedWithOpening: ImportField[] =
      opening !== null && current ? [...changed, 'openingBalance'] : changed;
    plan.push({
      rowNumber: row.rowNumber,
      code: parsed.data.code,
      name: parsed.data.name,
      action: !current ? 'create' : changedWithOpening.length > 0 ? 'update' : 'unchanged',
      issues: [],
      values: parsed.data,
      existingId: current?.id ?? null,
      changedFields: changedWithOpening,
      openingBalance: opening,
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

/** Writes one row needs: the customer, its audit entry, and the opening balance if any. */
export function writesForRow(row: Pick<ImportPlanRow, 'openingBalance'>): number {
  return row.openingBalance === null ? 2 : 3;
}
