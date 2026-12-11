import { describe, expect, it } from 'vitest';
import { parseGrn, type Grn, type GrnItem } from './grn';
import {
  canPrintReceipt,
  companyLines,
  discrepancyLines,
  infoRows,
  pdfFileName,
  pdfText,
  printTable,
  signatureLabels,
  type PrintInput,
} from './grnPrint';

const items: GrnItem[] = [
  {
    productId: 'p1',
    code: 'T1',
    name: 'Tea 400g',
    packSize: 24,
    baseUnit: 'pcs',
    qtySent: 50,
    qtyReceived: 40,
    unitPrice: 10_000,
    shortageAction: 'return',
    reason: 'Torn cartons',
  },
  {
    productId: 'p2',
    code: 'S1',
    name: 'Soap',
    packSize: 1,
    baseUnit: 'pcs',
    qtySent: 5,
    qtyReceived: 5,
    unitPrice: 2_000,
    shortageAction: null,
    reason: '',
  },
];

const grn: Grn = {
  ...parseGrn('g1', {}),
  grnNo: 'GRN-000012',
  status: 'approved',
  items,
  vehicleNo: 'WP CAB-1234',
  driverName: 'Nimal',
};

function input(kind: PrintInput['kind']): PrintInput {
  return {
    grn,
    kind,
    company: {
      name: 'Acme Foods',
      legalName: 'Acme Foods (Pvt) Ltd',
      address: '1 Galle Road, Colombo',
      phone: '0112345678',
      email: 'hello@acme.lk',
      vatRegNo: '123456789',
    },
    distributor: { name: 'Kandy Traders', address: '', phone: '' },
    storeName: 'Main store',
  };
}

describe('printTable', () => {
  it('prints the quantity, price and value of a GRN', () => {
    const table = printTable(input('grn'));
    expect(table.headers).toEqual(['#', 'Code', 'Product', 'Quantity', 'Unit price', 'Value']);
    expect(table.rows[0]).toEqual([
      '1',
      'T1',
      'Tea 400g',
      '2 cases + 2 pcs',
      'Rs. 100.00',
      'Rs. 5,000.00',
    ]);
    expect(table.totals.at(-1)).toBe('Rs. 5,100.00');
    expect(table.shortRows).toEqual([]);
  });

  it('shows sent, received and the difference on a receipt, and values what was received', () => {
    const table = printTable(input('receipt'));
    expect(table.headers).toContain('Difference');
    expect(table.rows[0]).toEqual([
      '1',
      'T1',
      'Tea 400g',
      '2 cases + 2 pcs',
      '1 case + 16 pcs',
      '-10 pcs',
      'Rs. 100.00',
      'Rs. 4,000.00',
    ]);
    expect(table.rows[1]?.[5]).toBe('—');
    expect(table.shortRows).toEqual([0]);
    expect(table.totals.at(-1)).toBe('Rs. 4,100.00');
  });
});

describe('print helpers', () => {
  it('explains each shortage on the receipt', () => {
    expect(discrepancyLines(grn)).toEqual([
      'Tea 400g: 10 pcs short, Return to store. Torn cartons',
    ]);
  });

  it('offers the receipt copy only after approval', () => {
    expect(canPrintReceipt(grn)).toBe(true);
    expect(canPrintReceipt({ ...grn, status: 'sent' })).toBe(false);
  });

  it('keeps the company header to the lines that have content', () => {
    expect(companyLines(input('grn').company)).toEqual([
      'Acme Foods (Pvt) Ltd',
      '1 Galle Road, Colombo',
      '0112345678  ·  hello@acme.lk',
      'VAT reg. 123456789',
    ]);
    expect(
      companyLines({
        ...input('grn').company,
        legalName: '',
        address: '',
        phone: '',
        email: '',
        vatRegNo: '',
      }),
    ).toEqual([]);
  });

  it('lists the facts and the signatures of each document', () => {
    const labels = infoRows(input('grn')).map((row) => row.label);
    expect(labels).toEqual([
      'GRN number',
      'Date',
      'Distributor',
      'From store',
      'Vehicle',
      'Driver',
    ]);
    expect(signatureLabels('grn')).toHaveLength(3);
    expect(signatureLabels('receipt')).toHaveLength(2);
  });

  it('names the files and replaces what the PDF font cannot draw', () => {
    expect(pdfFileName(input('grn'))).toBe('GRN-000012.pdf');
    expect(pdfFileName(input('receipt'))).toBe('GRN-000012-receipt.pdf');
    expect(pdfFileName({ ...input('grn'), grn: { ...grn, grnNo: '', id: 'abc' } })).toBe(
      'draft-abc.pdf',
    );
    expect(pdfText('Café ශ')).toBe('Café ?');
  });
});
