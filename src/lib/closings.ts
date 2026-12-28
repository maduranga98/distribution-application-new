/**
 * Day closings and rep shortages as the dashboard reads them. A closing is the
 * rep's count of stock, cash and cheques at the end of the day for one vehicle
 * (document id {vehicleId}_{YYYY-MM-DD}). The rep writes the declared counts;
 * the expected figures, the differences and every status change are written by
 * Cloud Functions, so a document is read tolerantly. Money is integer LKR
 * cents and stock is whole base units.
 */

import type { MessageKey } from './i18n';
import { isRecord, readBool, readDate, readInt, readText } from './readers';

export const CLOSING_STATUSES = ['submitted', 'approved', 'rejected', 'adjusted'] as const;
export type ClosingStatus = (typeof CLOSING_STATUSES)[number];

export const SHORTAGE_STATUSES = ['open', 'recovered', 'written_off', 'waived'] as const;
export type ShortageStatus = (typeof SHORTAGE_STATUSES)[number];

export const SHORTAGE_KINDS = ['stock', 'cash', 'cheque'] as const;
export type ShortageKind = (typeof SHORTAGE_KINDS)[number];

export const RESOLUTIONS = ['recovered', 'written_off', 'waived'] as const;
export type Resolution = (typeof RESOLUTIONS)[number];

export const MAX_NOTE_LENGTH = 300;

export const CLOSING_STATUS_KEYS: Record<ClosingStatus, MessageKey> = {
  submitted: 'closings.status.submitted',
  approved: 'closings.status.approved',
  rejected: 'closings.status.rejected',
  adjusted: 'closings.status.adjusted',
};

export const SHORTAGE_STATUS_KEYS: Record<ShortageStatus, MessageKey> = {
  open: 'shortages.status.open',
  recovered: 'shortages.status.recovered',
  written_off: 'shortages.status.written_off',
  waived: 'shortages.status.waived',
};

export const SHORTAGE_KIND_KEYS: Record<ShortageKind, MessageKey> = {
  stock: 'shortages.kind.stock',
  cash: 'shortages.kind.cash',
  cheque: 'shortages.kind.cheque',
};

export function isClosingStatus(value: unknown): value is ClosingStatus {
  return typeof value === 'string' && (CLOSING_STATUSES as readonly string[]).includes(value);
}

export function isShortageStatus(value: unknown): value is ShortageStatus {
  return typeof value === 'string' && (SHORTAGE_STATUSES as readonly string[]).includes(value);
}

export function isShortageKind(value: unknown): value is ShortageKind {
  return typeof value === 'string' && (SHORTAGE_KINDS as readonly string[]).includes(value);
}

export type StockLine = { productId: string; qty: number };

export type Totals = {
  stock: StockLine[];
  cash: number;
  cheques: number;
  chequeCount: number;
};

export type Differences = { stock: StockLine[]; cash: number; cheques: number };

/** One correction by the distributor: what the counts were, and what they became. */
export type HistoryEntry = {
  at: Date | null;
  by: string;
  note: string;
  before: Totals;
  after: Totals;
};

/** The rep's day in money, worked out by the backend. */
export type ProductLine = { productId: string; qty: number; amount: number };

export type DaySummary = {
  sold: ProductLine[];
  bills: number;
  /** Value of the items on the day's bills, before returns. */
  gross: number;
  /** Good and market goods taken off the day's bills. */
  salesReturned: ProductLine[];
  salesReturnAmount: number;
  marketReturned: ProductLine[];
  marketReturnAmount: number;
  sales: number;
  creditGiven: number;
  cheques: number;
  bank: number;
  creditCollected: number;
  returns: number;
  cashReturns: number;
  cash: number;
};

export type Closing = {
  /** Null until worked out, and on closings made before summaries existed. */
  summary: DaySummary | null;
  id: string;
  distributorId: string;
  vehicleId: string;
  repId: string;
  /** YYYY-MM-DD, Colombo. */
  date: string;
  status: ClosingStatus;
  version: number;
  declared: Totals;
  /** False when the rep only marked the day ended and nothing was counted. */
  counted: boolean;
  /** Null until the trigger has worked the figures out for this version. */
  expected: Totals | null;
  differences: Differences | null;
  repNote: string;
  reviewNote: string;
  reviewedBy: string;
  reviewedAt: Date | null;
  submittedAt: Date | null;
  history: HistoryEntry[];
  hasSurplus: boolean;
};

export function emptyTotals(): Totals {
  return { stock: [], cash: 0, cheques: 0, chequeCount: 0 };
}

function parseStock(value: unknown): StockLine[] {
  if (!Array.isArray(value)) return [];
  const lines: StockLine[] = [];
  for (const entry of value as unknown[]) {
    if (!isRecord(entry)) continue;
    const productId = readText(entry, 'productId');
    if (productId !== '') lines.push({ productId, qty: readInt(entry, 'qty') });
  }
  return lines;
}

function parseTotals(value: unknown): Totals | null {
  if (!isRecord(value)) return null;
  return {
    stock: parseStock(value.stock),
    cash: readInt(value, 'cash'),
    cheques: readInt(value, 'cheques'),
    chequeCount: readInt(value, 'chequeCount'),
  };
}

function parseDifferences(value: unknown): Differences | null {
  if (!isRecord(value)) return null;
  return {
    stock: parseStock(value.stock),
    cash: readInt(value, 'cash'),
    cheques: readInt(value, 'cheques'),
  };
}

function parseHistory(value: unknown): HistoryEntry[] {
  if (!Array.isArray(value)) return [];
  const entries: HistoryEntry[] = [];
  for (const raw of value as unknown[]) {
    if (!isRecord(raw)) continue;
    entries.push({
      at: readDate(raw, 'at'),
      by: readText(raw, 'by'),
      note: readText(raw, 'note'),
      before: parseTotals(raw.before) ?? emptyTotals(),
      after: parseTotals(raw.after) ?? emptyTotals(),
    });
  }
  return entries.sort((a, b) => (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0));
}

function parseProducts(value: unknown): ProductLine[] {
  if (!Array.isArray(value)) return [];
  return (value as unknown[]).filter(isRecord).map((line) => ({
    productId: readText(line, 'productId'),
    qty: readInt(line, 'qty'),
    amount: readInt(line, 'amount'),
  }));
}

function parseSummary(value: unknown): DaySummary | null {
  if (!isRecord(value)) return null;
  const sales = readInt(value, 'sales');
  return {
    sold: parseProducts(value.sold),
    bills: readInt(value, 'bills'),
    // Summaries made before returns came off the bill carry no gross figure.
    gross: readInt(value, 'gross', sales),
    salesReturned: parseProducts(value.salesReturned),
    salesReturnAmount: readInt(value, 'salesReturnAmount'),
    marketReturned: parseProducts(value.marketReturned),
    marketReturnAmount: readInt(value, 'marketReturnAmount'),
    sales,
    creditGiven: readInt(value, 'creditGiven'),
    cheques: readInt(value, 'cheques'),
    bank: readInt(value, 'bank'),
    creditCollected: readInt(value, 'creditCollected'),
    returns: readInt(value, 'returns'),
    cashReturns: readInt(value, 'cashReturns'),
    cash: readInt(value, 'cash'),
  };
}

export function parseClosing(id: string, raw: unknown): Closing {
  const data = isRecord(raw) ? raw : {};
  const status = data.status;
  const version = readInt(data, 'version', 1);
  const expected = parseTotals(data.expected);
  const ready = expected !== null && readInt(data, 'expectedVersion', 0) === version;
  return {
    id,
    distributorId: readText(data, 'distributorId'),
    vehicleId: readText(data, 'vehicleId'),
    repId: readText(data, 'repId'),
    date: readText(data, 'date'),
    status: isClosingStatus(status) ? status : 'submitted',
    version,
    declared: parseTotals(data.declared) ?? emptyTotals(),
    counted: readBool(data, 'counted', data.declared !== undefined),
    expected: ready ? expected : null,
    summary: ready ? parseSummary(data.summary) : null,
    differences: ready ? parseDifferences(data.differences) : null,
    repNote: readText(data, 'repNote'),
    reviewNote: readText(data, 'reviewNote'),
    reviewedBy: readText(data, 'reviewedBy'),
    reviewedAt: readDate(data, 'reviewedAt'),
    submittedAt: readDate(data, 'submittedAt'),
    history: parseHistory(data.history),
    hasSurplus: readBool(data, 'hasSurplus', false),
  };
}

/** Document id of a closing. */
export function closingKey(vehicleId: string, date: string): string {
  return `${vehicleId}_${date}`;
}

// ---------------------------------------------------------------- differences

export type DifferenceKind = 'pending' | 'none' | 'short' | 'over' | 'mixed';

/**
 * What kind of difference a closing has: 'pending' while the figures are being
 * worked out, 'short' when anything is short and nothing over, 'over' when
 * anything is over and nothing short, 'mixed' when both, else 'none'.
 */
export function differenceKind(closing: Pick<Closing, 'differences'>): DifferenceKind {
  const d = closing.differences;
  if (d === null) return 'pending';
  const amounts = [...d.stock.map((line) => line.qty), d.cash, d.cheques];
  const short = amounts.some((amount) => amount < 0);
  const over = amounts.some((amount) => amount > 0);
  if (short && over) return 'mixed';
  if (short) return 'short';
  if (over) return 'over';
  return 'none';
}

export const DIFFERENCE_KEYS: Record<DifferenceKind, MessageKey> = {
  pending: 'closings.diff.pending',
  none: 'closings.diff.none',
  short: 'closings.diff.short',
  over: 'closings.diff.over',
  mixed: 'closings.diff.mixed',
};

/** Whether a closing is waiting for the distributor to decide. */
export function isOpenClosing(closing: Pick<Closing, 'status'>): boolean {
  return closing.status === 'submitted' || closing.status === 'adjusted';
}

/** Approve and adjust need the expected figures; reject does not. */
export function closingActions(closing: Closing): {
  canApprove: boolean;
  canReject: boolean;
  canAdjust: boolean;
} {
  const open = isOpenClosing(closing);
  const ready = closing.expected !== null;
  return { canApprove: open && ready, canReject: open, canAdjust: open && ready };
}

// ----------------------------------------------------------------- stock rows

export type StockRow = {
  productId: string;
  /** Null while the expected figures are still being worked out. */
  expected: number | null;
  declared: number;
  /** Declared minus expected; null while expected is not known. */
  difference: number | null;
};

/** One row per product on either side, in product id order. */
export function stockRows(expected: Totals | null, declared: Totals): StockRow[] {
  const e = new Map((expected?.stock ?? []).map((line) => [line.productId, line.qty]));
  const d = new Map(declared.stock.map((line) => [line.productId, line.qty]));
  const ids = [...new Set([...e.keys(), ...d.keys()])].sort();
  return ids.map((productId) => {
    const exp = expected === null ? null : (e.get(productId) ?? 0);
    const dec = d.get(productId) ?? 0;
    return { productId, expected: exp, declared: dec, difference: exp === null ? null : dec - exp };
  });
}

// -------------------------------------------------------------------- filters

export type ClosingFilter = {
  /** YYYY-MM-DD, or '' for any day. */
  date: string;
  vehicleId: string;
  repId: string;
  status: ClosingStatus | 'all';
};

export const ALL_CLOSINGS: ClosingFilter = { date: '', vehicleId: '', repId: '', status: 'all' };

/** Whether any filter narrows the list. */
export function isFiltering(filter: ClosingFilter): boolean {
  return (
    filter.date !== '' || filter.vehicleId !== '' || filter.repId !== '' || filter.status !== 'all'
  );
}

export function filterClosings(rows: readonly Closing[], filter: ClosingFilter): Closing[] {
  return rows.filter(
    (row) =>
      (filter.date === '' || row.date === filter.date) &&
      (filter.vehicleId === '' || row.vehicleId === filter.vehicleId) &&
      (filter.repId === '' || row.repId === filter.repId) &&
      (filter.status === 'all' || row.status === filter.status),
  );
}

// ------------------------------------------------------------------- loadings

/** The part of a loading sheet the closing screens need. */
export type LoadingRef = {
  id: string;
  distributorId: string;
  vehicleId: string;
  date: string;
  status: string;
};

export function parseLoadingRef(id: string, raw: unknown): LoadingRef {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    distributorId: readText(data, 'distributorId'),
    vehicleId: readText(data, 'vehicleId'),
    date: readText(data, 'date'),
    status: readText(data, 'status'),
  };
}

/**
 * Vehicles loaded on `today` that have no closing for that day yet, one entry
 * per vehicle, in vehicle id order. A cancelled loading does not count.
 */
export function notYetClosed(
  loadings: readonly LoadingRef[],
  closings: readonly Pick<Closing, 'vehicleId' | 'date'>[],
  today: string,
): string[] {
  const closed = new Set(closings.filter((row) => row.date === today).map((row) => row.vehicleId));
  const loaded = new Set(
    loadings
      .filter((row) => row.date === today && row.status !== 'cancelled' && row.vehicleId !== '')
      .map((row) => row.vehicleId),
  );
  return [...loaded].filter((vehicleId) => !closed.has(vehicleId)).sort();
}

// ------------------------------------------------------------------ shortages

export type RepShortage = {
  id: string;
  closingId: string;
  repId: string;
  distributorId: string;
  vehicleId: string;
  kind: ShortageKind;
  productId: string;
  qty: number;
  /** Cents: the cost of missing goods, or the money that was short. */
  valueAtCost: number;
  status: ShortageStatus;
  note: string;
  createdAt: Date | null;
  resolvedAt: Date | null;
};

export function parseShortage(id: string, raw: unknown): RepShortage {
  const data = isRecord(raw) ? raw : {};
  const status = data.status;
  const kind = data.kind;
  return {
    id,
    closingId: readText(data, 'closingId'),
    repId: readText(data, 'repId'),
    distributorId: readText(data, 'distributorId'),
    vehicleId: readText(data, 'vehicleId'),
    kind: isShortageKind(kind) ? kind : 'stock',
    productId: readText(data, 'productId'),
    qty: readInt(data, 'qty'),
    valueAtCost: readInt(data, 'valueAtCost'),
    status: isShortageStatus(status) ? status : 'open',
    note: readText(data, 'note'),
    createdAt: readDate(data, 'createdAt'),
    resolvedAt: readDate(data, 'resolvedAt'),
  };
}

export type ShortageTotals = { count: number; value: number };

/** How many shortages are open and what they are worth in cents. */
export function openShortageTotals(
  rows: readonly Pick<RepShortage, 'status' | 'valueAtCost'>[],
): ShortageTotals {
  let count = 0;
  let value = 0;
  for (const row of rows) {
    if (row.status !== 'open') continue;
    count += 1;
    value += row.valueAtCost;
  }
  return { count, value };
}

/** Whether a note is needed to resolve a shortage this way (everything but recovered). */
export function resolutionNeedsNote(resolution: Resolution): boolean {
  return resolution !== 'recovered';
}

/**
 * Whether this role may resolve a loss of `valueCents` itself. A threshold of 0
 * (or none) means no limit; above it only an owner or a manager decides.
 */
export function mustAskStaff(
  role: string,
  valueCents: number,
  threshold: number,
  resolution: Resolution,
): boolean {
  if (resolution === 'recovered' || role === 'owner' || role === 'manager') return false;
  return threshold > 0 && valueCents > threshold;
}
