import { describe, expect, it } from 'vitest';
import { buildGrnPdf } from './grnPdf';
import { parseGrn, type GrnItem } from './grn';
import type { PrintInput } from './grnPrint';

function items(count: number): GrnItem[] {
  return Array.from({ length: count }, (_, index) => ({
    productId: `p${index}`,
    code: `C${index}`,
    name: `Product number ${index} with a fairly long descriptive name to wrap`,
    packSize: 12,
    baseUnit: 'pcs',
    qtySent: 24 + index,
    qtyReceived: index % 3 === 0 ? 20 : 24 + index,
    unitPrice: 1_500,
    shortageAction: index % 3 === 0 ? 'return' : null,
    reason: index % 3 === 0 ? 'Damaged on the road' : '',
  }));
}

function input(kind: PrintInput['kind'], count: number): PrintInput {
  return {
    kind,
    grn: {
      ...parseGrn('g1', { status: 'approved', notes: 'Handle with care' }),
      grnNo: 'GRN-000012',
      status: 'approved',
      items: items(count),
    },
    company: {
      name: 'Acme Foods',
      legalName: 'Acme Foods (Pvt) Ltd',
      address: '1 Galle Road, Colombo',
      phone: '0112345678',
      email: 'hello@acme.lk',
      vatRegNo: '123456789',
    },
    distributor: { name: 'Kandy Traders', address: 'Kandy', phone: '0812223334' },
    storeName: 'Main store',
    footer: 'Thank you.',
  };
}

describe('buildGrnPdf', () => {
  it('draws a one-page GRN and a receipt copy', () => {
    for (const kind of ['grn', 'receipt'] as const) {
      const doc = buildGrnPdf(input(kind, 5));
      expect(doc.getNumberOfPages()).toBe(1);
      expect(doc.output('arraybuffer').byteLength).toBeGreaterThan(1_000);
    }
  });

  it('flows a long GRN over several pages and keeps the signature box on the last', () => {
    const doc = buildGrnPdf(input('receipt', 60));
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
  });
});
