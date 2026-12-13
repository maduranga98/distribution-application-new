import { describe, expect, it } from 'vitest';
import { parseLoading, type Loading } from './loading';
import {
  buildLoadingPrint,
  infoRows,
  loadingPdfFileName,
  loadingStamp,
  loadingTable,
  signatureLabels,
  vehicleStockRows,
  type LoadingPrintInput,
} from './loadingPrint';

function loading(overrides: Partial<Loading> = {}): Loading {
  return {
    ...parseLoading('l1', {
      date: '2026-03-02',
      distributorId: 'd1',
      vehicleId: 'v1',
      repId: 'r1',
      status: 'posted',
      loadingNo: 'LD-000123',
      note: 'Early start',
      lines: [
        { productId: 'p1', name: 'Tea 400g', qty: 30, unitPrice: 1_500 },
        { productId: 'p2', name: 'Biscuits', qty: 12, unitPrice: 250 },
      ],
    }),
    ...overrides,
  };
}

function input(overrides: Partial<Loading> = {}): LoadingPrintInput {
  return {
    loading: loading(overrides),
    company: {
      name: 'Acme Foods',
      legalName: 'Acme Foods (Pvt) Ltd',
      address: '1 Galle Road, Colombo',
      phone: '0112345678',
      email: 'hello@acme.lk',
      vatRegNo: '123456789',
    },
    distributorName: 'Kandy Traders',
    vehicleName: 'CAB-1234',
    repName: 'Nimal',
    products: new Map([
      ['p1', { code: 'TEA', packSize: 12, baseUnit: 'pcs' }],
      ['p2', { code: 'BIS', packSize: 1, baseUnit: 'pcs' }],
    ]),
    vehicleStock: [
      { productId: 'p2', name: 'Biscuits', qty: 12 },
      { productId: 'p1', name: 'Tea 400g', qty: 30 },
      { productId: 'p3', name: 'Empty', qty: 0 },
    ],
    stockAt: new Date('2026-03-02T04:00:00Z'),
    footer: 'Thank you.',
  };
}

describe('loadingPdfFileName', () => {
  it('uses the number, or the id for a draft', () => {
    expect(loadingPdfFileName({ id: 'l1', loadingNo: 'LD-000123' })).toBe('LD-000123.pdf');
    expect(loadingPdfFileName({ id: 'abc/1', loadingNo: '' })).toBe('draft-abc-1.pdf');
  });
});

describe('loadingStamp', () => {
  it('marks drafts and cancelled sheets only', () => {
    expect(loadingStamp({ status: 'posted' })).toBeNull();
    expect(loadingStamp({ status: 'draft' })).toBe('DRAFT');
    expect(loadingStamp({ status: 'cancelled' })).toBe('CANCELLED');
  });
});

describe('loadingTable', () => {
  it('shows quantities in cases and loose units with values', () => {
    const table = loadingTable(input());
    expect(table.rows).toHaveLength(2);
    expect(table.rows[0]?.[1]).toBe('TEA');
    expect(table.rows[0]?.[3]).toMatch(/2/);
    expect(table.rows[0]?.[3]).toMatch(/6/);
    expect(table.rows[0]?.[5]).toContain('450.00');
    expect(table.totals[5]).toContain('480.00');
    expect(table.numeric).toEqual([3, 4, 5]);
  });
});

describe('infoRows', () => {
  it('lists number, date, distributor, vehicle, rep and when it was posted', () => {
    const posted = infoRows(input({ postedAt: new Date('2026-03-02T05:00:00Z') }));
    expect(posted.map((row) => row.value)).toEqual(
      expect.arrayContaining(['LD-000123', 'Kandy Traders', 'CAB-1234', 'Nimal']),
    );
    expect(posted).toHaveLength(6);
    expect(infoRows(input())).toHaveLength(5);
  });

  it('shows a dash for what is missing and a draft marker for no number', () => {
    const rows = infoRows({ ...input({ loadingNo: '' }), vehicleName: '', repName: '' });
    expect(rows[0]?.value).toBe('Draft');
    expect(rows.find((row) => row.label === 'Vehicle')?.value).toBe('—');
  });
});

describe('vehicleStockRows', () => {
  it('lists what the vehicle holds, by name, without empty lines', () => {
    const rows = vehicleStockRows(input());
    expect(rows.map((row) => row[0])).toEqual(['Biscuits', 'Tea 400g']);
  });
});

describe('buildLoadingPrint', () => {
  it('has the storekeeper and rep signature boxes', () => {
    expect(signatureLabels()).toEqual(['Storekeeper', 'Rep']);
    expect(buildLoadingPrint(input()).signatures).toEqual(['Storekeeper', 'Rep']);
  });

  it('carries the note, the cancel reason and the footer', () => {
    const content = buildLoadingPrint(input({ status: 'cancelled', cancelReason: 'Wrong vehicle' }));
    expect(content.stamp).toBe('CANCELLED');
    expect(content.notes).toEqual(['Early start', 'Cancelled: Wrong vehicle', 'Thank you.']);
    expect(content.companyName).toBe('Acme Foods');
    expect(content.number).toBe('LD-000123');
  });
});
