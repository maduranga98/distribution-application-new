import { describe, expect, it } from 'vitest';
import { buildLoadingPdf } from './loadingPdf';
import { parseLoading } from './loading';
import type { LoadingPrintInput } from './loadingPrint';

function input(count: number, status: 'posted' | 'draft' | 'cancelled' = 'posted'): LoadingPrintInput {
  const lines = Array.from({ length: count }, (_, index) => ({
    productId: `p${index}`,
    name: `Product number ${index} with a fairly long descriptive name to wrap`,
    qty: 24 + index,
    unitPrice: 1_500,
  }));
  return {
    loading: {
      ...parseLoading('l1', { date: '2026-03-02', distributorId: 'd1', vehicleId: 'v1', lines }),
      loadingNo: status === 'draft' ? '' : 'LD-000123',
      status,
      cancelReason: status === 'cancelled' ? 'Wrong vehicle' : '',
      note: 'Early start',
    },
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
    products: new Map(
      lines.map((line) => [line.productId, { code: line.productId.toUpperCase(), packSize: 12, baseUnit: 'pcs' as const }]),
    ),
    vehicleStock: lines.map((line) => ({ productId: line.productId, name: line.name, qty: line.qty })),
    stockAt: new Date('2026-03-02T04:00:00Z'),
    footer: 'Thank you.',
  };
}

describe('buildLoadingPdf', () => {
  it('draws a one-page A4 sheet', () => {
    const doc = buildLoadingPdf(input(5), 'a4');
    expect(doc.getNumberOfPages()).toBe(1);
    expect(doc.output('arraybuffer').byteLength).toBeGreaterThan(1_000);
  });

  it('flows a long loading over several pages', () => {
    expect(buildLoadingPdf(input(80), 'a4').getNumberOfPages()).toBeGreaterThan(1);
  });

  it('draws the compact roll as one page whose length grows with the lines', () => {
    const short = buildLoadingPdf(input(3), 'compact');
    const long = buildLoadingPdf(input(40), 'compact');
    expect(short.getNumberOfPages()).toBe(1);
    expect(long.getNumberOfPages()).toBe(1);
    expect(long.internal.pageSize.getHeight()).toBeGreaterThan(short.internal.pageSize.getHeight());
  });

  it('stamps draft and cancelled sheets in both layouts', () => {
    for (const status of ['draft', 'cancelled'] as const) {
      for (const layout of ['a4', 'compact'] as const) {
        expect(buildLoadingPdf(input(4, status), layout).getNumberOfPages()).toBe(1);
      }
    }
  });
});
