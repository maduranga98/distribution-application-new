import { describe, expect, it } from 'vitest';
import {
  applyReceipt,
  buildItems,
  checkStock,
  countByStatus,
  defaultReceipt,
  filterByStatus,
  grnActions,
  grnFormSchema,
  hasStockShortage,
  parseGrn,
  receiptIssues,
  receivedTotals,
  sentTotals,
  storeStock,
  summariseDiscrepancy,
  toReceiptPayload,
  type Grn,
  type GrnItem,
} from './grn';
import type { StockBalance } from './productHistory';
import { parseProduct } from './products';

function item(productId: string, qtySent: number, extra: Partial<GrnItem> = {}): GrnItem {
  return {
    productId,
    code: productId.toUpperCase(),
    name: `Product ${productId}`,
    packSize: 12,
    baseUnit: 'pcs',
    qtySent,
    qtyReceived: null,
    unitPrice: 2_500,
    shortageAction: null,
    reason: '',
    ...extra,
  };
}

function grn(status: Grn['status'], items: GrnItem[] = [item('p1', 24)]): Grn {
  return { ...parseGrn('g1', {}), status, items, distributorId: 'd1' };
}

const balance = (location: string, productId: string, qty: number): StockBalance => ({
  id: `${location}_${productId}`,
  productId,
  location,
  locationType: 'store',
  locationId: location.replace('store_', ''),
  qty,
});

describe('parseGrn', () => {
  it('reads a stored GRN and drops malformed lines', () => {
    const parsed = parseGrn('g1', {
      status: 'sent',
      grnNo: 'GRN-000012',
      distributorId: 'd1',
      fromStoreId: 's1',
      vehicleNo: 'WP CAB-1234',
      items: [
        {
          productId: 'p1',
          code: 'P1',
          name: 'Tea',
          packSize: 24,
          baseUnit: 'pcs',
          qtySent: 48,
          unitPrice: 1000,
          qtyReceived: null,
        },
        { name: 'no id' },
        'junk',
      ],
    });
    expect(parsed.status).toBe('sent');
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]).toMatchObject({ qtySent: 48, qtyReceived: null, packSize: 24 });
    expect(parsed.vehicleNo).toBe('WP CAB-1234');
  });

  it('falls back safely on missing data', () => {
    const parsed = parseGrn('x', null);
    expect(parsed).toMatchObject({ status: 'draft', grnNo: '', items: [] });
    expect(parsed.discrepancy.hasDiscrepancy).toBe(false);
  });

  it('uses the stored discrepancy summary when there is one', () => {
    const parsed = parseGrn('g', {
      status: 'approved',
      items: [],
      discrepancy: { hasDiscrepancy: true, shortLines: 2, qtyShort: 9, valueShort: 4500 },
    });
    expect(parsed.discrepancy).toMatchObject({
      hasDiscrepancy: true,
      shortLines: 2,
      valueShort: 4500,
    });
  });
});

describe('totals and discrepancy', () => {
  const items = [
    item('p1', 10, { qtyReceived: 6, shortageAction: 'writeOff', reason: 'Lost' }),
    item('p2', 4, { qtyReceived: 4 }),
  ];

  it('adds up what was sent and what was received, in integer cents', () => {
    expect(sentTotals(items)).toEqual({ lines: 2, qty: 14, value: 35_000 });
    expect(receivedTotals(items)).toEqual({ lines: 2, qty: 10, value: 25_000 });
  });

  it('summarises shortages', () => {
    expect(summariseDiscrepancy(items)).toMatchObject({
      hasDiscrepancy: true,
      shortLines: 1,
      qtyShort: 4,
      qtyWrittenOff: 4,
      qtyReturned: 0,
      valueShort: 10_000,
    });
    expect(summariseDiscrepancy([item('p1', 3)]).hasDiscrepancy).toBe(false);
  });
});

describe('grnFormSchema', () => {
  const valid = {
    distributorId: 'd1',
    fromStoreId: 's1',
    vehicleNo: ' WP CAB-1234 ',
    driverName: 'Nimal',
    notes: '',
    lines: [{ productId: 'p1', qtySent: 24 }],
  };

  it('accepts a valid draft and trims the text', () => {
    const result = grnFormSchema.safeParse(valid);
    expect(result.success && result.data.vehicleNo).toBe('WP CAB-1234');
  });

  it('needs a distributor, a store and at least one line', () => {
    const messages = (input: unknown) => {
      const result = grnFormSchema.safeParse(input);
      return result.success ? [] : result.error.issues.map((issue) => issue.message);
    };
    expect(messages({ ...valid, distributorId: '' })).toContain('grn.error.distributor');
    expect(messages({ ...valid, fromStoreId: '' })).toContain('grn.error.store');
    expect(messages({ ...valid, lines: [] })).toContain('grn.error.lines');
  });

  it('refuses zero, fractional or huge quantities and repeated products', () => {
    for (const qtySent of [0, -1, 1.5, 2_000_000_000]) {
      expect(
        grnFormSchema.safeParse({ ...valid, lines: [{ productId: 'p1', qtySent }] }).success,
      ).toBe(false);
    }
    const twice = grnFormSchema.safeParse({
      ...valid,
      lines: [
        { productId: 'p1', qtySent: 1 },
        { productId: 'p1', qtySent: 2 },
      ],
    });
    expect(twice.success).toBe(false);
    if (!twice.success) expect(twice.error.issues[0]?.message).toBe('grn.error.duplicateProduct');
  });

  it('allows 50 lines and refuses 51', () => {
    const lines = (count: number) =>
      Array.from({ length: count }, (_, index) => ({ productId: `p${index}`, qtySent: 1 }));
    expect(grnFormSchema.safeParse({ ...valid, lines: lines(50) }).success).toBe(true);
    expect(grnFormSchema.safeParse({ ...valid, lines: lines(51) }).success).toBe(false);
  });
});

describe('buildItems', () => {
  it('takes the name, pack size and distributor price from the products', () => {
    const product = parseProduct('p1', {
      code: 'T1',
      name: 'Tea 400g',
      packSize: 24,
      baseUnit: 'pcs',
      distributorPrice: 123_456,
    });
    const items = buildItems(
      [
        { productId: 'p1', qtySent: 48 },
        { productId: 'gone', qtySent: 1 },
      ],
      new Map([['p1', product]]),
    );
    expect(items).toEqual([
      {
        productId: 'p1',
        code: 'T1',
        name: 'Tea 400g',
        packSize: 24,
        baseUnit: 'pcs',
        qtySent: 48,
        qtyReceived: null,
        unitPrice: 123_456,
        shortageAction: null,
        reason: '',
      },
    ]);
  });
});

describe('live stock check', () => {
  const balances = [
    balance('store_s1', 'p1', 30),
    balance('store_s1', 'p2', 5),
    balance('store_s2', 'p1', 999),
    balance('dist_d1', 'p1', 999),
  ];

  it('reads only the chosen store', () => {
    const stock = storeStock(balances, 's1');
    expect(stock.get('p1')).toBe(30);
    expect(stock.get('p2')).toBe(5);
    expect(stock.has('p3')).toBe(false);
  });

  it('marks the lines the store cannot cover, and treats no balance as zero', () => {
    const stock = storeStock(balances, 's1');
    const checks = checkStock(
      [
        { productId: 'p1', qtySent: 30 },
        { productId: 'p2', qtySent: 8 },
        { productId: 'p3', qtySent: 1 },
      ],
      stock,
    );
    expect(checks.map((check) => check.short)).toEqual([0, 3, 1]);
    expect(hasStockShortage(checks)).toBe(true);
    expect(hasStockShortage(checks.slice(0, 1))).toBe(false);
  });
});

describe('receipt', () => {
  const items = [item('p1', 10), item('p2', 4)];

  it('starts as received in full, with no issues', () => {
    const entries = defaultReceipt(items);
    expect(entries.map((entry) => entry.qtyReceived)).toEqual([10, 4]);
    expect(receiptIssues(items, entries).size).toBe(0);
  });

  it('asks for a reason and a choice on a shortage, and refuses more than was sent', () => {
    const entries = defaultReceipt(items);
    entries[0] = { ...(entries[0] as (typeof entries)[number]), qtyReceived: 7 };
    entries[1] = { ...(entries[1] as (typeof entries)[number]), qtyReceived: 5 };
    const issues = receiptIssues(items, entries);
    expect(issues.get('p1')).toEqual(['reason', 'action']);
    expect(issues.get('p2')).toEqual(['over']);

    entries[0] = {
      ...(entries[0] as (typeof entries)[number]),
      reason: 'Torn',
      shortageAction: 'return',
    };
    entries[1] = { ...(entries[1] as (typeof entries)[number]), qtyReceived: 4 };
    expect(receiptIssues(items, entries).size).toBe(0);
  });

  it('sends a reason and an action only for lines that are short', () => {
    const entries = defaultReceipt(items);
    entries[0] = { productId: 'p1', qtyReceived: 7, reason: ' Torn ', shortageAction: 'writeOff' };
    entries[1] = { productId: 'p2', qtyReceived: 4, reason: 'stale', shortageAction: 'return' };
    expect(toReceiptPayload(items, entries)).toEqual([
      { productId: 'p1', qtyReceived: 7, reason: 'Torn', shortageAction: 'writeOff' },
      { productId: 'p2', qtyReceived: 4 },
    ]);
  });

  it('shows the discrepancy of the counts as they are entered', () => {
    const entries = defaultReceipt(items);
    entries[0] = { productId: 'p1', qtyReceived: 6, reason: 'Lost', shortageAction: 'writeOff' };
    const summary = summariseDiscrepancy(applyReceipt(items, entries));
    expect(summary).toMatchObject({
      shortLines: 1,
      qtyShort: 4,
      qtyWrittenOff: 4,
      valueShort: 10_000,
    });
  });
});

describe('filters', () => {
  const rows = [grn('draft'), grn('sent'), grn('sent'), grn('approved'), grn('cancelled')];

  it('filters by status and counts them', () => {
    expect(filterByStatus(rows, 'all')).toHaveLength(5);
    expect(filterByStatus(rows, 'sent')).toHaveLength(2);
    expect(filterByStatus(rows, 'toReceive')).toHaveLength(2);
    expect(filterByStatus(rows, 'rejected')).toHaveLength(0);
    expect(countByStatus(rows)).toEqual({
      draft: 1,
      sent: 2,
      approved: 1,
      rejected: 0,
      cancelled: 1,
    });
  });
});

describe('grnActions', () => {
  it('lets company staff edit, send and cancel drafts, and cancel sent GRNs only', () => {
    expect(grnActions(grn('draft'), 'store', false)).toMatchObject({
      canEdit: true,
      canSend: true,
      canCancel: true,
      canReceive: false,
    });
    expect(grnActions(grn('sent'), 'owner', false)).toMatchObject({
      canEdit: false,
      canSend: false,
      canCancel: true,
    });
    expect(grnActions(grn('approved'), 'owner', false).canCancel).toBe(false);
    expect(grnActions(grn('rejected'), 'manager', false).canCancel).toBe(false);
  });

  it('lets only the distributor receive or reject a sent GRN', () => {
    expect(grnActions(grn('sent'), 'distributor', false)).toMatchObject({
      canReceive: true,
      canReject: true,
      canCancel: false,
      canSend: false,
    });
    expect(grnActions(grn('approved'), 'distributor', false).canReceive).toBe(false);
    expect(grnActions(grn('sent'), 'owner', false).canReceive).toBe(false);
  });

  it('lets a direct-mode distributor manage its own drafts', () => {
    expect(grnActions(grn('draft'), 'distributor', true)).toMatchObject({
      canEdit: true,
      canSend: true,
    });
    expect(grnActions(grn('draft'), 'distributor', false)).toMatchObject({
      canEdit: false,
      canSend: false,
    });
  });
});
