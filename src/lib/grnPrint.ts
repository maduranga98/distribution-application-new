/**
 * What the printed GRN says, as plain data. The jsPDF drawing is in
 * grnPdf.ts; keeping the content here makes it testable without a PDF.
 */

import { formatDate, formatDateTime } from './dates';
import { receivedTotals, sentTotals, isShort, type Grn } from './grn';
import { t } from './i18n';
import { formatLkr } from './money';
import { formatQuantity } from './units';

/** 'grn': the document that travels with the goods. 'receipt': the confirmation copy after approval. */
export type PrintKind = 'grn' | 'receipt';

export type PrintCompany = {
  name: string;
  legalName: string;
  address: string;
  phone: string;
  email: string;
  vatRegNo: string;
};

export type PrintParty = { name: string; address: string; phone: string };

export type PrintInput = {
  grn: Grn;
  kind: PrintKind;
  company: PrintCompany;
  distributor: PrintParty;
  storeName: string;
  /** Text printed under the table, e.g. the company's receipt footer. */
  footer?: string;
};

export type PrintTable = {
  headers: string[];
  /** One row per product line. */
  rows: string[][];
  /** Rows to highlight (a shortage on a receipt). */
  shortRows: number[];
  /** The totals row, aligned to the headers. */
  totals: string[];
  /** Indexes of columns to right-align. */
  numeric: number[];
};

/** A receipt copy needs the receipt to exist. */
export function canPrintReceipt(grn: Grn): boolean {
  return grn.status === 'approved';
}

export function printTitle(kind: PrintKind): string {
  return kind === 'receipt' ? t('grn.print.receiptTitle') : t('grn.print.title');
}

/**
 * Characters jsPDF's built-in fonts cannot draw (anything beyond Latin-1) are
 * replaced so a Sinhala product name prints as '?' rather than as noise.
 */
export function pdfText(value: string): string {
  let out = '';
  for (const char of value) out += char.charCodeAt(0) <= 255 ? char : '?';
  return out;
}

/** The company's address block, one line per non-empty part. */
export function companyLines(company: PrintCompany): string[] {
  const contact = [company.phone, company.email].filter((part) => part !== '').join('  ·  ');
  return [
    company.legalName && company.legalName !== company.name ? company.legalName : '',
    company.address,
    contact,
    company.vatRegNo ? t('grn.print.vatReg', { number: company.vatRegNo }) : '',
  ].filter((line) => line !== '');
}

export type InfoRow = { label: string; value: string };

/** The facts block: number, dates, parties, vehicle. */
export function infoRows(input: PrintInput): InfoRow[] {
  const { grn, kind, distributor, storeName } = input;
  const rows: InfoRow[] = [
    { label: t('grn.print.number'), value: grn.grnNo || t('grn.print.draftNumber') },
    {
      label: t('grn.print.date'),
      value: grn.sentAt ? formatDate(grn.sentAt) : grn.createdAt ? formatDate(grn.createdAt) : '—',
    },
    { label: t('grn.print.distributor'), value: distributor.name || '—' },
    { label: t('grn.print.store'), value: storeName || '—' },
    { label: t('grn.print.vehicle'), value: grn.vehicleNo || '—' },
    { label: t('grn.print.driver'), value: grn.driverName || '—' },
  ];
  if (kind === 'receipt' && grn.approvedAt) {
    rows.push({
      label: t('grn.print.receivedOn'),
      value: formatDateTime(grn.approvedAt),
    });
  }
  return rows;
}

/** The product table. A receipt copy shows sent, received and the difference. */
export function printTable(input: PrintInput): PrintTable {
  const { grn, kind } = input;
  const receipt = kind === 'receipt';
  const sent = sentTotals(grn.items);
  const received = receivedTotals(grn.items);

  const headers = receipt
    ? [
        '#',
        t('grn.col.code'),
        t('grn.col.product'),
        t('grn.col.sent'),
        t('grn.col.received'),
        t('grn.col.difference'),
        t('grn.col.unitPrice'),
        t('grn.col.value'),
      ]
    : [
        '#',
        t('grn.col.code'),
        t('grn.col.product'),
        t('grn.col.quantity'),
        t('grn.col.unitPrice'),
        t('grn.col.value'),
      ];

  const shortRows: number[] = [];
  const rows = grn.items.map((item, index) => {
    const qtyText = (qty: number) => formatQuantity(qty, item.packSize, item.baseUnit);
    const common = [String(index + 1), item.code, item.name];
    if (!receipt) {
      return [
        ...common,
        qtyText(item.qtySent),
        formatLkr(item.unitPrice),
        formatLkr(item.qtySent * item.unitPrice),
      ];
    }
    const got = item.qtyReceived ?? item.qtySent;
    if (isShort(item)) shortRows.push(index);
    return [
      ...common,
      qtyText(item.qtySent),
      qtyText(got),
      got === item.qtySent ? '—' : `-${qtyText(item.qtySent - got)}`,
      formatLkr(item.unitPrice),
      formatLkr(got * item.unitPrice),
    ];
  });

  const totals = receipt
    ? ['', '', t('grn.print.total'), '', '', '', '', formatLkr(received.value)]
    : ['', '', t('grn.print.total'), '', '', formatLkr(sent.value)];
  const numeric = receipt ? [3, 4, 5, 6, 7] : [3, 4, 5];
  return { headers, rows, shortRows, totals, numeric };
}

/** Lines under the table that explain each shortage (receipt copy only). */
export function discrepancyLines(grn: Grn): string[] {
  return grn.items.flatMap((item) => {
    if (!isShort(item)) return [];
    const short = item.qtySent - (item.qtyReceived ?? item.qtySent);
    const action =
      item.shortageAction === 'writeOff' ? t('grn.shortage.writeOff') : t('grn.shortage.return');
    return [
      t('grn.print.shortLine', {
        name: item.name,
        qty: formatQuantity(short, item.packSize, item.baseUnit),
        action,
        reason: item.reason,
      }),
    ];
  });
}

/** The signature boxes: who signs, in print order. */
export function signatureLabels(kind: PrintKind): string[] {
  return kind === 'receipt'
    ? [t('grn.print.sign.receivedBy'), t('grn.print.sign.issuedBy')]
    : [
        t('grn.print.sign.issuedBy'),
        t('grn.print.sign.deliveredBy'),
        t('grn.print.sign.receivedBy'),
      ];
}

/** File name for a download: GRN-000012.pdf, GRN-000012-receipt.pdf. */
export function pdfFileName(input: PrintInput): string {
  const base = (input.grn.grnNo || `draft-${input.grn.id}`).replace(/[^A-Za-z0-9._-]/g, '-');
  return input.kind === 'receipt' ? `${base}-receipt.pdf` : `${base}.pdf`;
}
