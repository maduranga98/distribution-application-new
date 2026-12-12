/**
 * What a printed loading sheet says, as plain data. The jsPDF drawing is in
 * loadingPdf.ts; keeping the content here makes it testable without a PDF.
 * Follows grnPrint.ts and billPrint.ts: the same company header, the same
 * Latin-1 text handling and the same signature block.
 */

import { formatDate, formatDateTime } from './dates';
import { companyLines, type PrintCompany } from './grnPrint';
import { t } from './i18n';
import { linesValue, type Loading } from './loading';
import { formatLkr } from './money';
import { formatQuantity, type BaseUnit } from './units';

export type { PrintCompany } from './grnPrint';

/** 'a4': the full page. 'compact': a narrow roll for a thermal printer. */
export type LoadingLayout = 'a4' | 'compact';

export type LoadingProductInfo = { code: string; packSize: number; baseUnit: BaseUnit };

export type VehicleStockLine = { productId: string; name: string; qty: number };

export type LoadingPrintInput = {
  loading: Loading;
  company: PrintCompany;
  distributorName: string;
  /** The vehicle's registration number. */
  vehicleName: string;
  repName: string;
  /** Pack size and unit of each product, to show quantities in cases and loose units. */
  products: ReadonlyMap<string, LoadingProductInfo>;
  /** What the vehicle holds once the loading is on it. */
  vehicleStock: readonly VehicleStockLine[];
  /** When `vehicleStock` was read. */
  stockAt: Date;
  /** Text printed under the table, e.g. the company's footer. */
  footer?: string;
};

export type InfoRow = { label: string; value: string };

export type LoadingTable = {
  headers: string[];
  rows: string[][];
  /** The totals row, aligned to the headers. */
  totals: string[];
  /** Indexes of the columns to right-align. */
  numeric: number[];
};

export type LoadingPrintContent = {
  title: string;
  number: string;
  /** 'CANCELLED' or 'DRAFT' when the sheet is not a live loading, else null. Drawn faintly across the page. */
  stamp: string | null;
  companyName: string;
  companyLines: string[];
  facts: InfoRow[];
  table: LoadingTable;
  stockHeading: string;
  /** [product, quantity] rows of the vehicle's stock. */
  stockRows: string[][];
  notes: string[];
  signatures: string[];
};

/** File name for a download: LD-000123.pdf, or draft-{id}.pdf for a sheet with no number. */
export function loadingPdfFileName(loading: Pick<Loading, 'id' | 'loadingNo'>): string {
  const base = (loading.loadingNo || `draft-${loading.id}`).replace(/[^A-Za-z0-9._-]/g, '-');
  return `${base}.pdf`;
}

function infoOf(product: LoadingProductInfo | undefined): { packSize: number; baseUnit: BaseUnit } {
  return product
    ? { packSize: product.packSize, baseUnit: product.baseUnit }
    : { packSize: 1, baseUnit: 'pcs' };
}

function quantityText(
  qty: number,
  productId: string,
  products: ReadonlyMap<string, LoadingProductInfo>,
): string {
  const { packSize, baseUnit } = infoOf(products.get(productId));
  return formatQuantity(qty, packSize, baseUnit);
}

export function loadingStamp(loading: Pick<Loading, 'status'>): string | null {
  if (loading.status === 'cancelled') return t('loading.print.stamp.cancelled');
  if (loading.status === 'draft') return t('loading.print.stamp.draft');
  return null;
}

/** The facts block: number, date, distributor, vehicle, rep. */
export function infoRows(input: LoadingPrintInput): InfoRow[] {
  const { loading } = input;
  const rows: InfoRow[] = [
    { label: t('loading.print.number'), value: loading.loadingNo || t('loading.print.draftNumber') },
    { label: t('loading.print.date'), value: loading.date ? formatDate(loading.date) : '—' },
    { label: t('loading.print.distributor'), value: input.distributorName || '—' },
    { label: t('loading.print.vehicle'), value: input.vehicleName || '—' },
    { label: t('loading.print.rep'), value: input.repName || '—' },
  ];
  if (loading.postedAt) {
    rows.push({ label: t('loading.print.postedOn'), value: formatDateTime(loading.postedAt) });
  }
  return rows;
}

/** The product table: lines in cases and loose units, with prices and values. */
export function loadingTable(input: LoadingPrintInput): LoadingTable {
  const { loading, products } = input;
  const rows = loading.lines.map((line, index) => [
    String(index + 1),
    products.get(line.productId)?.code ?? '',
    line.name,
    quantityText(line.qty, line.productId, products),
    formatLkr(line.unitPrice),
    formatLkr(line.qty * line.unitPrice),
  ]);
  return {
    headers: [
      '#',
      t('loading.col.code'),
      t('loading.col.product'),
      t('loading.col.quantity'),
      t('loading.col.unitPrice'),
      t('loading.col.value'),
    ],
    rows,
    totals: ['', '', t('loading.print.total'), '', '', formatLkr(linesValue(loading.lines))],
    numeric: [3, 4, 5],
  };
}

/** The vehicle's stock once loaded: products it holds, by name. */
export function vehicleStockRows(input: LoadingPrintInput): string[][] {
  return input.vehicleStock
    .filter((line) => line.qty > 0)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((line) => [line.name, quantityText(line.qty, line.productId, input.products)]);
}

/** The signature boxes: who signs, in print order. */
export function signatureLabels(): string[] {
  return [t('loading.print.sign.storekeeper'), t('loading.print.sign.rep')];
}

/** Everything the PDF draws, in both layouts. */
export function buildLoadingPrint(input: LoadingPrintInput): LoadingPrintContent {
  const { loading, company } = input;
  const notes = [
    ...(loading.note !== '' ? [loading.note] : []),
    ...(loading.status === 'cancelled' && loading.cancelReason !== ''
      ? [t('loading.print.cancelledBecause', { reason: loading.cancelReason })]
      : []),
    ...(input.footer ? [input.footer] : []),
  ];
  return {
    title: t('loading.print.title'),
    number: loading.loadingNo || t('loading.print.draftNumber'),
    stamp: loadingStamp(loading),
    companyName: company.name,
    companyLines: companyLines(company),
    facts: infoRows(input),
    table: loadingTable(input),
    stockHeading: t('loading.print.stockAfter', { time: formatDateTime(input.stockAt) }),
    stockRows: vehicleStockRows(input),
    notes,
    signatures: signatureLabels(),
  };
}
