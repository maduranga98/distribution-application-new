import { describe, expect, it } from 'vitest';
import {
  committableRows,
  IMPORT_HEADERS,
  planImport,
  readImportMatrix,
  templateSheets,
  writesForRow,
  type ImportContext,
  type ImportField,
  type ImportRow,
} from './customerImport';
import { parseCustomer, toStoredFields, emptyCustomerValues, type Customer } from './customers';

const ROUTES = [
  { id: 'r1', code: 'R1', active: true },
  { id: 'r2', code: 'R2', active: false },
];
const REPS = [
  { uid: 'rep1', repCode: 'ABC', active: true },
  { uid: 'rep2', repCode: 'XYZ', active: false },
];
const PRICE_LISTS = [{ id: 'pl1', name: 'Wholesale 2026' }];

function existingCustomer(overrides: Record<string, unknown> = {}): Customer {
  const stored = toStoredFields({
    ...emptyCustomerValues({ creditDays: 14 }),
    code: 'SHOP-1',
    name: 'Perera Stores',
    phone: '0771234567',
    area: 'Colombo',
  });
  return parseCustomer('c1', { ...stored, distributorId: 'd1', ...overrides });
}

function context(overrides: Partial<ImportContext> = {}): ImportContext {
  return {
    distributorId: 'd1',
    defaults: { creditDays: 30 },
    routes: ROUTES,
    reps: REPS,
    priceLists: PRICE_LISTS,
    existing: [],
    openings: new Map(),
    ...overrides,
  };
}

function row(rowNumber: number, cells: Partial<Record<ImportField, string>>): ImportRow {
  const blank = Object.fromEntries(Object.keys(IMPORT_HEADERS).map((key) => [key, ''])) as Record<
    ImportField,
    string
  >;
  return { rowNumber, cells: { ...blank, ...cells } };
}

const GOOD = { code: 'shop-9', name: 'Silva Stores', phone: '0771112222' };

describe('readImportMatrix', () => {
  it('matches headings in any order, ignoring case and punctuation', () => {
    const result = readImportMatrix([
      ['PHONE', 'shop name', 'CODE', 'Route Code'],
      ['0771112222', 'Silva', 'a1', 'r1'],
      ['', '', '', ''],
      ['0771113333', 'Fernando', 'a2', ''],
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]?.cells).toMatchObject({ code: 'a1', name: 'Silva', routeCode: 'r1' });
    expect(result.rows[1]?.rowNumber).toBe(4);
  });

  it('reports missing required columns', () => {
    const result = readImportMatrix([
      ['Code', 'Shop name'],
      ['a', 'b'],
    ]);
    expect(result).toEqual({ ok: false, reason: 'missingColumns', missing: ['phone'] });
  });

  it('reports an empty sheet and too many rows', () => {
    expect(readImportMatrix([])).toMatchObject({ ok: false, reason: 'empty' });
    const many = [['Code', 'Shop name', 'Phone']];
    for (let i = 0; i < 5001; i += 1) many.push([`C${i}`, 'Shop', '0771112222']);
    expect(readImportMatrix(many)).toMatchObject({ ok: false, reason: 'tooManyRows' });
  });

  it('reads numeric phone cells the way a spreadsheet stores them', () => {
    const result = readImportMatrix([
      ['Code', 'Shop name', 'Phone'],
      ['a', 'b', 771112222],
    ]);
    expect(result.ok && result.rows[0]?.cells.phone).toBe('771112222');
  });
});

describe('planImport: new rows', () => {
  it('creates a valid row and resolves route, rep and price list codes to ids', () => {
    const plan = planImport(
      [row(2, { ...GOOD, routeCode: 'r1', repCode: 'abc', priceList: 'wholesale 2026' })],
      context(),
    );
    const planned = plan.rows[0];
    expect(planned?.action).toBe('create');
    expect(planned?.values).toMatchObject({
      code: 'SHOP-9',
      routeId: 'r1',
      repId: 'rep1',
      priceListId: 'pl1',
      creditDays: 30,
    });
    expect(plan.counts).toEqual({ create: 1, update: 0, unchanged: 0, error: 0 });
  });

  it('errors on an unknown route, rep or price list', () => {
    const plan = planImport(
      [
        row(2, { ...GOOD, routeCode: 'NOPE' }),
        row(3, { ...GOOD, code: 'B', repCode: 'NOPE' }),
        row(4, { ...GOOD, code: 'C', priceList: 'Missing list' }),
      ],
      context(),
    );
    expect(plan.rows.map((r) => r.action)).toEqual(['error', 'error', 'error']);
    expect(plan.rows[0]?.issues[0]).toMatchObject({
      field: 'routeCode',
      key: 'customers.import.error.unknownRoute',
    });
    expect(plan.rows[1]?.issues[0]?.key).toBe('customers.import.error.unknownRep');
    expect(plan.rows[2]?.issues[0]?.key).toBe('customers.import.error.unknownPriceList');
  });

  it('treats an inactive route or rep as unknown', () => {
    const plan = planImport(
      [row(2, { ...GOOD, routeCode: 'R2' }), row(3, { ...GOOD, code: 'B', repCode: 'XYZ' })],
      context(),
    );
    expect(plan.rows.map((r) => r.action)).toEqual(['error', 'error']);
  });

  it('errors on a bad phone, an empty code and a missing name', () => {
    const plan = planImport(
      [
        row(2, { ...GOOD, phone: '12345' }),
        row(3, { ...GOOD, code: '' }),
        row(4, { ...GOOD, code: 'D', name: '' }),
      ],
      context(),
    );
    expect(plan.rows[0]?.issues.map((i) => i.field)).toContain('phone');
    expect(plan.rows[0]?.issues.map((i) => i.key)).toContain('customers.error.phone');
    expect(plan.rows[1]?.issues.map((i) => i.field)).toContain('code');
    expect(plan.rows[2]?.issues.map((i) => i.field)).toContain('name');
  });

  it('accepts a landline, an international mobile and a number that lost its zero', () => {
    const plan = planImport(
      [
        row(2, { ...GOOD, phone: '0112345678' }),
        row(3, { ...GOOD, code: 'B', phone: '+94771112222' }),
        row(4, { ...GOOD, code: 'C', phone: '771112222' }),
      ],
      context(),
    );
    expect(plan.rows.map((r) => r.action)).toEqual(['create', 'create', 'create']);
    expect(plan.rows[2]?.values?.phone).toBe('0771112222');
  });

  it('flags a code that appears twice in the file, pointing at the first row', () => {
    const plan = planImport([row(2, GOOD), row(3, { ...GOOD, name: 'Other' })], context());
    expect(plan.rows[0]?.action).toBe('create');
    expect(plan.rows[1]?.action).toBe('error');
    expect(plan.rows[1]?.issues[0]).toMatchObject({
      key: 'customers.import.error.duplicateCode',
      params: { row: 2 },
    });
  });

  it('treats codes that differ only in case as the same code', () => {
    const plan = planImport([row(2, GOOD), row(3, { ...GOOD, code: 'SHOP-9' })], context());
    expect(plan.rows[1]?.action).toBe('error');
  });

  it('reports a bad credit limit, credit days, type, active flag and coordinates', () => {
    const plan = planImport(
      [
        row(2, { ...GOOD, creditLimit: 'lots' }),
        row(3, { ...GOOD, code: 'B', creditDays: '-3' }),
        row(4, { ...GOOD, code: 'C', customerType: 'kiosk' }),
        row(5, { ...GOOD, code: 'D', active: 'maybe' }),
        row(6, { ...GOOD, code: 'E', latitude: '6.9' }),
        row(7, { ...GOOD, code: 'F', latitude: '99', longitude: '79' }),
      ],
      context(),
    );
    expect(plan.rows.every((r) => r.action === 'error')).toBe(true);
    expect(plan.rows[0]?.issues[0]?.field).toBe('creditLimit');
    expect(plan.rows[1]?.issues[0]?.field).toBe('creditDays');
    expect(plan.rows[2]?.issues[0]?.field).toBe('customerType');
    expect(plan.rows[3]?.issues[0]?.field).toBe('active');
    expect(plan.rows[4]?.issues.map((i) => i.field)).toContain('longitude');
    expect(plan.rows[5]?.issues.map((i) => i.field)).toContain('latitude');
  });

  it('converts rupees to integer cents', () => {
    const plan = planImport([row(2, { ...GOOD, creditLimit: '50,000.50' })], context());
    expect(plan.rows[0]?.values?.creditLimit).toBe(5_000_050);
  });

  it('keeps good rows committable when others have errors', () => {
    const plan = planImport([row(2, GOOD), row(3, { ...GOOD, code: 'B', phone: 'x' })], context());
    expect(committableRows(plan).map((r) => r.rowNumber)).toEqual([2]);
  });
});

describe('planImport: re-import updates by code', () => {
  it('updates an existing customer, matching the code case-insensitively', () => {
    const plan = planImport(
      [row(2, { code: 'shop-1', name: 'Perera Super', phone: '0771234567' })],
      context({ existing: [existingCustomer()] }),
    );
    const planned = plan.rows[0];
    expect(planned?.action).toBe('update');
    expect(planned?.existingId).toBe('c1');
    expect(planned?.changedFields).toEqual(['name']);
  });

  it('keeps stored values where the cell is blank', () => {
    const plan = planImport(
      [row(2, { code: 'SHOP-1', name: 'Perera Stores', phone: '0771234567', creditLimit: '1000' })],
      context({ existing: [existingCustomer()] }),
    );
    expect(plan.rows[0]?.values).toMatchObject({ area: 'Colombo', creditLimit: 100_000 });
    expect(plan.rows[0]?.changedFields).toEqual(['creditLimit']);
  });

  it('marks an identical row as unchanged', () => {
    const plan = planImport(
      [row(2, { code: 'SHOP-1', name: 'Perera Stores', phone: '0771234567' })],
      context({ existing: [existingCustomer()] }),
    );
    expect(plan.rows[0]?.action).toBe('unchanged');
    expect(committableRows(plan)).toHaveLength(0);
  });

  it('refuses to update a customer that was merged into another', () => {
    const plan = planImport(
      [row(2, { code: 'SHOP-1', name: 'Perera Stores', phone: '0771234567' })],
      context({ existing: [existingCustomer({ mergedInto: 'c9' })] }),
    );
    expect(plan.rows[0]?.action).toBe('error');
    expect(plan.rows[0]?.issues[0]?.key).toBe('customers.import.error.merged');
  });

  it('only matches the distributor’s own customers (the context carries only those)', () => {
    const plan = planImport(
      [row(2, { code: 'SHOP-1', name: 'Mine', phone: '0771234567' })],
      context({ existing: [] }),
    );
    expect(plan.rows[0]?.action).toBe('create');
    expect(plan.rows[0]?.existingId).toBeNull();
  });
});

describe('planImport: opening balances', () => {
  it('records the opening balance of a new customer in cents', () => {
    const plan = planImport([row(2, { ...GOOD, openingBalance: '1,250.75' })], context());
    expect(plan.rows[0]?.openingBalance).toBe(125_075);
    expect(writesForRow(plan.rows[0] ?? { openingBalance: null })).toBe(3);
  });

  it('writes nothing extra when no opening balance is given', () => {
    const plan = planImport(
      [row(2, GOOD), row(3, { ...GOOD, code: 'B', openingBalance: '0' })],
      context(),
    );
    expect(plan.rows.map((r) => r.openingBalance)).toEqual([null, null]);
    expect(writesForRow({ openingBalance: null })).toBe(2);
  });

  it('adds an opening balance to an existing customer that has none', () => {
    const plan = planImport(
      [
        row(2, {
          code: 'SHOP-1',
          name: 'Perera Stores',
          phone: '0771234567',
          openingBalance: '500',
        }),
      ],
      context({ existing: [existingCustomer()] }),
    );
    expect(plan.rows[0]?.action).toBe('update');
    expect(plan.rows[0]?.openingBalance).toBe(50_000);
    expect(plan.rows[0]?.changedFields).toEqual(['openingBalance']);
  });

  it('ignores an opening balance already recorded with the same amount', () => {
    const plan = planImport(
      [
        row(2, {
          code: 'SHOP-1',
          name: 'Perera Stores',
          phone: '0771234567',
          openingBalance: '500',
        }),
      ],
      context({ existing: [existingCustomer()], openings: new Map([['c1', 50_000]]) }),
    );
    expect(plan.rows[0]?.action).toBe('unchanged');
    expect(plan.rows[0]?.openingBalance).toBeNull();
  });

  it('errors when a different opening balance is already recorded', () => {
    const plan = planImport(
      [
        row(2, {
          code: 'SHOP-1',
          name: 'Perera Stores',
          phone: '0771234567',
          openingBalance: '900',
        }),
      ],
      context({ existing: [existingCustomer()], openings: new Map([['c1', 50_000]]) }),
    );
    expect(plan.rows[0]?.action).toBe('error');
    expect(plan.rows[0]?.issues[0]?.key).toBe('customers.import.error.openingExists');
  });

  it('errors on an opening balance that is not a number', () => {
    const plan = planImport([row(2, { ...GOOD, openingBalance: 'abc' })], context());
    expect(plan.rows[0]?.action).toBe('error');
    expect(plan.rows[0]?.issues[0]?.field).toBe('openingBalance');
  });
});

describe('templateSheets', () => {
  it('has a header-only customers sheet with every column, a guide and the codes', () => {
    const sheets = templateSheets({
      routes: [{ code: 'R1', name: 'Route one' }],
      reps: [{ repCode: 'ABC', displayName: 'Amal' }],
      priceLists: [{ name: 'Wholesale' }],
    });
    expect(sheets).toHaveLength(3);
    expect(sheets[0]?.rows).toEqual([Object.values(IMPORT_HEADERS)]);
    expect(sheets[1]?.rows.length).toBeGreaterThan(Object.keys(IMPORT_HEADERS).length);
    expect(sheets[2]?.rows[1]).toEqual(['R1', 'Route one', '', 'ABC', 'Amal', '', 'Wholesale']);
  });
});
