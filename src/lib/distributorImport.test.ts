import { describe, expect, it } from 'vitest';
import {
  BATCH_WRITE_LIMIT,
  IMPORT_FIELDS,
  IMPORT_HEADERS,
  MAX_IMPORT_ROWS,
  chunkByWrites,
  committableRows,
  planImport,
  readImportMatrix,
  templateSheets,
  type ImportRow,
} from './distributorImport';
import { parseDistributor, toStoredFields, emptyDistributorValues } from './distributors';

const HEADERS = IMPORT_FIELDS.map((field) => IMPORT_HEADERS[field]);
const DEFAULTS = { paymentTermsDays: 30 };

function matrix(...rows: unknown[][]): unknown[][] {
  return [HEADERS, ...rows];
}

function row(
  cells: Partial<Record<(typeof IMPORT_FIELDS)[number], string>>,
  rowNumber = 2,
): ImportRow {
  return {
    rowNumber,
    cells: Object.fromEntries(IMPORT_FIELDS.map((f) => [f, cells[f] ?? ''])) as ImportRow['cells'],
  };
}

function stored(code: string, phone: string, extra: Record<string, unknown> = {}) {
  const base = toStoredFields({
    ...emptyDistributorValues(30),
    code,
    name: `Name ${code}`,
    ownerName: 'Owner',
    phone,
  });
  return parseDistributor(`id-${code}`, { ...base, ...extra });
}

describe('readImportMatrix', () => {
  it('maps headings in any order, ignoring case and punctuation', () => {
    const result = readImportMatrix([
      ['PHONE', 'code', 'Owner Name', 'name', 'Credit limit (LKR)'],
      ['0771234567', 'dst-1', 'Nimal', 'Perera', 150000],
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows[0]).toMatchObject({
      rowNumber: 2,
      cells: { phone: '0771234567', code: 'dst-1', ownerName: 'Nimal', creditLimit: '150000' },
    });
  });

  it('reports missing required columns', () => {
    const result = readImportMatrix([['Code', 'Name']]);
    expect(result).toEqual({
      ok: false,
      reason: 'missingColumns',
      missing: ['ownerName', 'phone'],
    });
  });

  it('skips blank rows but keeps spreadsheet row numbers', () => {
    const result = readImportMatrix(
      matrix([], ['A1', 'x', 'y', '0771234567'], ['', ''], ['B2', 'x', 'y', '0712345678']),
    );
    expect(result.ok && result.rows.map((r) => r.rowNumber)).toEqual([3, 5]);
  });

  it('reports an empty sheet and too many rows', () => {
    expect(readImportMatrix([])).toMatchObject({ ok: false, reason: 'empty' });
    expect(readImportMatrix([['', '']])).toMatchObject({ ok: false, reason: 'empty' });
    const many = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => [
      `C${i}`,
      'n',
      'o',
      '0771234567',
    ]);
    expect(readImportMatrix(matrix(...many))).toMatchObject({ ok: false, reason: 'tooManyRows' });
  });

  it('turns numeric cells into text', () => {
    const result = readImportMatrix([
      ['Code', 'Name', 'Owner', 'Phone'],
      ['A1', 'n', 'o', 771234567],
    ]);
    expect(result.ok && result.rows[0]?.cells.phone).toBe('771234567');
  });
});

describe('templateSheets', () => {
  it('has the headings row and a guide that covers every column', () => {
    const [data, guide] = templateSheets();
    expect(data?.rows).toEqual([HEADERS]);
    const guided = guide?.rows.map((r) => r[0]) ?? [];
    for (const header of HEADERS) expect(guided).toContain(header);
    // The template reads back as a valid, empty import.
    expect(readImportMatrix(data?.rows ?? [])).toEqual({ ok: true, rows: [] });
  });
});

describe('planImport: new distributors', () => {
  it('creates a valid row with defaults and normalised values', () => {
    const plan = planImport(
      [
        row({
          code: 'dst-1',
          name: 'Perera',
          ownerName: 'Nimal',
          phone: '771234567',
          creditLimit: '1500.5',
        } as never),
      ],
      [],
      { paymentTermsDays: 45 },
    );
    const first = plan.rows[0];
    expect(first?.action).toBe('create');
    expect(first?.values).toMatchObject({
      code: 'DST-1',
      phone: '0771234567',
      creditLimit: 150_050,
      paymentTermsDays: 45,
      tradeDiscountPercent: 0,
      active: true,
    });
    expect(plan.counts).toEqual({ create: 1, update: 0, unchanged: 0, error: 0 });
  });

  it('reports every problem on a row', () => {
    const plan = planImport(
      [
        row({
          code: '',
          name: '',
          ownerName: '',
          phone: '123',
          tradeDiscountPercent: '101',
          creditLimit: 'abc',
        }),
      ],
      [],
      DEFAULTS,
    );
    const issues = plan.rows[0]?.issues ?? [];
    expect(plan.rows[0]?.action).toBe('error');
    expect(plan.rows[0]?.values).toBeNull();
    const fields = issues.map((i) => i.field);
    expect(fields).toEqual(
      expect.arrayContaining([
        'code',
        'name',
        'ownerName',
        'phone',
        'tradeDiscountPercent',
        'creditLimit',
      ]),
    );
  });

  it('rejects fractions, negatives and bad flags', () => {
    const base = { code: 'A1', name: 'n', ownerName: 'o', phone: '0771234567' };
    const fractional = planImport([row({ ...base, tradeDiscountPercent: '2.5' })], [], DEFAULTS);
    expect(fractional.rows[0]?.issues[0]?.key).toBe('distributors.error.integer');
    const negative = planImport([row({ ...base, creditLimit: '-5' })], [], DEFAULTS);
    expect(negative.rows[0]?.action).toBe('error');
    const flag = planImport([row({ ...base, active: 'maybe' })], [], DEFAULTS);
    expect(flag.rows[0]?.issues[0]?.key).toBe('distributors.import.error.active');
  });

  it('flags a code or phone repeated in the file', () => {
    const a = { code: 'A1', name: 'n', ownerName: 'o', phone: '0771234567' };
    const plan = planImport(
      [row(a, 2), row({ ...a, phone: '0712345678' }, 3), row({ ...a, code: 'B2' }, 4)],
      [],
      DEFAULTS,
    );
    expect(plan.rows.map((r) => r.action)).toEqual(['create', 'error', 'error']);
    expect(plan.rows[1]?.issues[0]).toMatchObject({
      key: 'distributors.import.error.duplicateCode',
      params: { row: 2 },
    });
    expect(plan.rows[2]?.issues[0]).toMatchObject({
      key: 'distributors.import.error.duplicatePhone',
      params: { row: 2 },
    });
  });

  it('flags a phone already used by another stored distributor', () => {
    const plan = planImport(
      [row({ code: 'NEW', name: 'n', ownerName: 'o', phone: '0771234567' })],
      [stored('OLD', '0771234567')],
      DEFAULTS,
    );
    expect(plan.rows[0]?.issues[0]).toMatchObject({
      key: 'distributors.import.error.phoneUsed',
      params: { code: 'OLD' },
    });
  });
});

describe('planImport: re-importing updates by code', () => {
  const existing = [stored('DST-1', '0771234567', { creditLimit: 100_000, area: 'Kandy' })];

  it('updates only the changed columns and keeps values for blank cells', () => {
    const plan = planImport([row({ code: 'dst-1', creditLimit: '2500' })], existing, DEFAULTS);
    const first = plan.rows[0];
    expect(first?.action).toBe('update');
    expect(first?.existingId).toBe('id-DST-1');
    expect(first?.changedFields).toEqual(['creditLimit']);
    expect(first?.values).toMatchObject({
      creditLimit: 250_000,
      area: 'Kandy',
      name: 'Name DST-1',
    });
  });

  it('marks an identical row unchanged and does not commit it', () => {
    const plan = planImport([row({ code: 'DST-1', area: 'Kandy' })], existing, DEFAULTS);
    expect(plan.rows[0]?.action).toBe('unchanged');
    expect(committableRows(plan)).toHaveLength(0);
  });

  it('lets a row keep its own phone number', () => {
    const plan = planImport([row({ code: 'DST-1', phone: '771234567' })], existing, DEFAULTS);
    expect(plan.rows[0]?.action).toBe('unchanged');
  });

  it('refuses to deactivate, but can activate', () => {
    const off = planImport([row({ code: 'DST-1', active: 'no' })], existing, DEFAULTS);
    expect(off.rows[0]?.issues[0]?.key).toBe('distributors.import.error.deactivate');
    const inactive = [stored('DST-2', '0712345678', { active: false })];
    const on = planImport([row({ code: 'DST-2', active: 'yes' })], inactive, DEFAULTS);
    expect(on.rows[0]).toMatchObject({ action: 'update', changedFields: ['active'] });
  });

  it('counts creates, updates, unchanged and errors', () => {
    const plan = planImport(
      [
        row({ code: 'NEW', name: 'n', ownerName: 'o', phone: '0700000001' }, 2),
        row({ code: 'DST-1', creditLimit: '9' }, 3),
        row({ code: 'DST-1', area: 'Kandy' }, 4),
        row({ code: 'BAD' }, 5),
      ],
      existing,
      DEFAULTS,
    );
    expect(plan.counts).toEqual({ create: 1, update: 1, unchanged: 0, error: 2 });
  });
});

describe('chunkByWrites', () => {
  it('keeps every batch within 400 writes, two writes per row', () => {
    const rows = Array.from({ length: 1001 }, (_, i) => i);
    const batches = chunkByWrites(rows);
    expect(batches.every((batch) => batch.length * 2 <= BATCH_WRITE_LIMIT)).toBe(true);
    expect(batches.map((batch) => batch.length)).toEqual([200, 200, 200, 200, 200, 1]);
    expect(batches.flat()).toEqual(rows);
  });

  it('returns no batches for no rows', () => {
    expect(chunkByWrites([])).toEqual([]);
  });
});
