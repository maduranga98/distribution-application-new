/**
 * Goods received notes (GRNs): types, reading documents, the draft form
 * schema, the live stock check, the distributor's receipt check, filters and
 * totals. Pure logic; the stock moves themselves happen in the GRN Cloud
 * Functions (functions/src/grn), which repeat the checks that matter.
 *
 * Quantities are base units, prices integer LKR cents per base unit.
 *
 * Life of a GRN:
 *   draft -> sent -> approved | rejected      (sendGrn, approveGrn, rejectGrn)
 *   draft | sent -> cancelled                 (cancelGrn)
 * In a direct-mode company a sent GRN is approved at once.
 */

import { z } from 'zod';
import type { MessageKey } from './i18n';
import { isRecord, readBool, readDate, readInt, readText } from './readers';
import type { StockBalance } from './productHistory';
import type { Product } from './products';
import { storeLocation } from './stockLocations';
import { MAX_QUANTITY, isBaseUnit, DEFAULT_BASE_UNIT, type BaseUnit } from './units';

// ------------------------------------------------------------------ statuses

export const GRN_STATUSES = ['draft', 'sent', 'approved', 'rejected', 'cancelled'] as const;
export type GrnStatus = (typeof GRN_STATUSES)[number];

export function isGrnStatus(value: unknown): value is GrnStatus {
  return typeof value === 'string' && (GRN_STATUSES as readonly string[]).includes(value);
}

/** Statuses a distributor may read (rules: drafts stay inside the company). */
export const DISTRIBUTOR_VISIBLE_STATUSES: readonly GrnStatus[] = [
  'sent',
  'approved',
  'rejected',
  'cancelled',
];

export const GRN_STATUS_KEYS: Record<GrnStatus, MessageKey> = {
  draft: 'grn.status.draft',
  sent: 'grn.status.sent',
  approved: 'grn.status.approved',
  rejected: 'grn.status.rejected',
  cancelled: 'grn.status.cancelled',
};

export const GRN_STATUS_TONES: Record<
  GrnStatus,
  'neutral' | 'accent' | 'success' | 'warning' | 'danger'
> = {
  draft: 'neutral',
  sent: 'accent',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'warning',
};

/** What happens to goods that did not arrive. */
export const SHORTAGE_ACTIONS = ['return', 'writeOff'] as const;
export type ShortageAction = (typeof SHORTAGE_ACTIONS)[number];

export function isShortageAction(value: unknown): value is ShortageAction {
  return typeof value === 'string' && (SHORTAGE_ACTIONS as readonly string[]).includes(value);
}

export const SHORTAGE_ACTION_KEYS: Record<ShortageAction, MessageKey> = {
  return: 'grn.shortage.return',
  writeOff: 'grn.shortage.writeOff',
};

/** Same limits as the functions. */
export const MAX_GRN_LINES = 50;
export const MAX_REASON_LENGTH = 200;

// --------------------------------------------------------------------- types

export type GrnItem = {
  productId: string;
  code: string;
  name: string;
  packSize: number;
  baseUnit: BaseUnit;
  qtySent: number;
  /** Null until the distributor has counted the goods. */
  qtyReceived: number | null;
  unitPrice: number;
  shortageAction: ShortageAction | null;
  reason: string;
};

export type Discrepancy = {
  hasDiscrepancy: boolean;
  shortLines: number;
  qtySent: number;
  qtyReceived: number;
  qtyShort: number;
  qtyReturned: number;
  qtyWrittenOff: number;
  /** Cents. */
  valueShort: number;
};

export type Grn = {
  id: string;
  /** Empty for a draft: the number is given when the GRN is sent. */
  grnNo: string;
  status: GrnStatus;
  distributorId: string;
  fromStoreId: string;
  items: GrnItem[];
  notes: string;
  vehicleNo: string;
  driverName: string;
  orderId: string;
  createdBy: string;
  createdByName: string;
  createdAt: Date | null;
  sentAt: Date | null;
  approvedBy: string;
  approvedAt: Date | null;
  /** Approved at once by the system (direct mode). */
  autoApproved: boolean;
  rejectReason: string;
  rejectedAt: Date | null;
  cancelReason: string;
  cancelledAt: Date | null;
  discrepancy: Discrepancy;
};

// ------------------------------------------------------------ reading data

function parseItem(raw: unknown): GrnItem | null {
  if (!isRecord(raw)) return null;
  const productId = readText(raw, 'productId');
  if (productId === '') return null;
  const unit = raw.baseUnit;
  const received = raw.qtyReceived;
  const action = raw.shortageAction;
  return {
    productId,
    code: readText(raw, 'code'),
    name: readText(raw, 'name'),
    packSize: Math.max(1, readInt(raw, 'packSize', 1)),
    baseUnit: isBaseUnit(unit) ? unit : DEFAULT_BASE_UNIT,
    qtySent: readInt(raw, 'qtySent'),
    qtyReceived: typeof received === 'number' && Number.isSafeInteger(received) ? received : null,
    unitPrice: readInt(raw, 'unitPrice'),
    shortageAction: isShortageAction(action) ? action : null,
    reason: readText(raw, 'reason'),
  };
}

/** The discrepancy of items whose qtyReceived is set; an unset one counts as fully received. */
export function summariseDiscrepancy(items: readonly GrnItem[]): Discrepancy {
  const summary: Discrepancy = {
    hasDiscrepancy: false,
    shortLines: 0,
    qtySent: 0,
    qtyReceived: 0,
    qtyShort: 0,
    qtyReturned: 0,
    qtyWrittenOff: 0,
    valueShort: 0,
  };
  for (const item of items) {
    const received = item.qtyReceived ?? item.qtySent;
    const short = item.qtySent - received;
    summary.qtySent += item.qtySent;
    summary.qtyReceived += received;
    if (short > 0) {
      summary.shortLines += 1;
      summary.qtyShort += short;
      summary.valueShort += short * item.unitPrice;
      if (item.shortageAction === 'return') summary.qtyReturned += short;
      if (item.shortageAction === 'writeOff') summary.qtyWrittenOff += short;
    }
  }
  summary.hasDiscrepancy = summary.shortLines > 0;
  return summary;
}

function readDiscrepancy(raw: unknown, items: readonly GrnItem[]): Discrepancy {
  if (!isRecord(raw)) return summariseDiscrepancy(items);
  return {
    hasDiscrepancy: readBool(raw, 'hasDiscrepancy', false),
    shortLines: readInt(raw, 'shortLines'),
    qtySent: readInt(raw, 'qtySent'),
    qtyReceived: readInt(raw, 'qtyReceived'),
    qtyShort: readInt(raw, 'qtyShort'),
    qtyReturned: readInt(raw, 'qtyReturned'),
    qtyWrittenOff: readInt(raw, 'qtyWrittenOff'),
    valueShort: readInt(raw, 'valueShort'),
  };
}

/** Reads a GRN document tolerantly. */
export function parseGrn(id: string, raw: unknown): Grn {
  const data = isRecord(raw) ? raw : {};
  const status = data.status;
  const rawItems: unknown[] = Array.isArray(data.items) ? (data.items as unknown[]) : [];
  const items = rawItems.flatMap((entry) => {
    const item = parseItem(entry);
    return item ? [item] : [];
  });
  return {
    id,
    grnNo: readText(data, 'grnNo'),
    status: isGrnStatus(status) ? status : 'draft',
    distributorId: readText(data, 'distributorId'),
    fromStoreId: readText(data, 'fromStoreId'),
    items,
    notes: readText(data, 'notes'),
    vehicleNo: readText(data, 'vehicleNo'),
    driverName: readText(data, 'driverName'),
    orderId: readText(data, 'orderId'),
    createdBy: readText(data, 'createdBy'),
    createdByName: readText(data, 'createdByName'),
    createdAt: readDate(data, 'createdAt'),
    sentAt: readDate(data, 'sentAt'),
    approvedBy: readText(data, 'approvedBy'),
    approvedAt: readDate(data, 'approvedAt'),
    autoApproved: readBool(data, 'autoApproved', false),
    rejectReason: readText(data, 'rejectReason'),
    rejectedAt: readDate(data, 'rejectedAt'),
    cancelReason: readText(data, 'cancelReason'),
    cancelledAt: readDate(data, 'cancelledAt'),
    discrepancy: readDiscrepancy(data.discrepancy, items),
  };
}

// ------------------------------------------------------------------- totals

export type GrnTotals = {
  lines: number;
  /** Base units sent. */
  qty: number;
  /** Value at the GRN unit prices, in cents. */
  value: number;
};

/** What the GRN carries: the quantity sent and its value. */
export function sentTotals(items: readonly GrnItem[]): GrnTotals {
  let qty = 0;
  let value = 0;
  for (const item of items) {
    qty += item.qtySent;
    value += item.qtySent * item.unitPrice;
  }
  return { lines: items.length, qty, value };
}

/** What the distributor accepted: the quantity received and its value. */
export function receivedTotals(items: readonly GrnItem[]): GrnTotals {
  let qty = 0;
  let value = 0;
  for (const item of items) {
    const received = item.qtyReceived ?? item.qtySent;
    qty += received;
    value += received * item.unitPrice;
  }
  return { lines: items.length, qty, value };
}

/** Whether a line arrived short. */
export function isShort(item: GrnItem): boolean {
  return item.qtyReceived !== null && item.qtyReceived < item.qtySent;
}

// --------------------------------------------------------------- draft form

export type GrnLineValues = { productId: string; qtySent: number };

export type GrnFormValues = {
  distributorId: string;
  fromStoreId: string;
  vehicleNo: string;
  driverName: string;
  notes: string;
  lines: GrnLineValues[];
};

export function emptyGrnValues(distributorId = ''): GrnFormValues {
  return {
    distributorId,
    fromStoreId: '',
    vehicleNo: '',
    driverName: '',
    notes: '',
    lines: [],
  };
}

const optionalText = (max: number) =>
  z.string({ error: 'grn.error.required' }).trim().max(max, { error: 'grn.error.tooLong' });

const lineSchema = z.object({
  productId: z.string({ error: 'grn.error.product' }).min(1, { error: 'grn.error.product' }),
  qtySent: z
    .number({ error: 'grn.error.quantity' })
    .int({ error: 'grn.error.quantity' })
    .min(1, { error: 'grn.error.quantity' })
    .max(MAX_QUANTITY, { error: 'grn.error.quantity' }),
});

export const grnFormSchema = z
  .object({
    distributorId: z
      .string({ error: 'grn.error.distributor' })
      .min(1, { error: 'grn.error.distributor' }),
    fromStoreId: z.string({ error: 'grn.error.store' }).min(1, { error: 'grn.error.store' }),
    vehicleNo: optionalText(40),
    driverName: optionalText(80),
    notes: optionalText(500),
    lines: z
      .array(lineSchema, { error: 'grn.error.lines' })
      .min(1, { error: 'grn.error.lines' })
      .max(MAX_GRN_LINES, { error: 'grn.error.tooManyLines' }),
  })
  .superRefine((values, context) => {
    const seen = new Set<string>();
    for (const [index, line] of values.lines.entries()) {
      if (seen.has(line.productId)) {
        context.addIssue({
          code: 'custom',
          path: ['lines', index, 'productId'],
          message: 'grn.error.duplicateProduct',
        });
      }
      seen.add(line.productId);
    }
  });

/** The stored lines for the form lines: names, pack size and price taken from the products. */
export function buildItems(
  lines: readonly GrnLineValues[],
  products: ReadonlyMap<string, Product>,
): GrnItem[] {
  return lines.flatMap((line) => {
    const product = products.get(line.productId);
    if (!product) return [];
    return [
      {
        productId: product.id,
        code: product.code,
        name: product.name,
        packSize: product.packSize,
        baseUnit: product.baseUnit,
        qtySent: line.qtySent,
        qtyReceived: null,
        unitPrice: product.distributorPrice,
        shortageAction: null,
        reason: '',
      },
    ];
  });
}

/** A draft as the form shows it. */
export function toFormValues(grn: Grn): GrnFormValues {
  return {
    distributorId: grn.distributorId,
    fromStoreId: grn.fromStoreId,
    vehicleNo: grn.vehicleNo,
    driverName: grn.driverName,
    notes: grn.notes,
    lines: grn.items.map((item) => ({ productId: item.productId, qtySent: item.qtySent })),
  };
}

// --------------------------------------------------------------- stock check

/** What a store holds, by product id, from the stock balances. */
export function storeStock(
  balances: readonly StockBalance[],
  storeId: string,
): ReadonlyMap<string, number> {
  const location = storeLocation(storeId);
  const stock = new Map<string, number>();
  for (const balance of balances) {
    if (balance.location === location) stock.set(balance.productId, balance.qty);
  }
  return stock;
}

export type LineStock = {
  productId: string;
  available: number;
  requested: number;
  /** Units missing from the store; 0 when it can cover the line. */
  short: number;
};

/** The live stock-on-hand check of every line against one store. */
export function checkStock(
  lines: readonly GrnLineValues[],
  stock: ReadonlyMap<string, number>,
): LineStock[] {
  return lines.map((line) => {
    const available = stock.get(line.productId) ?? 0;
    return {
      productId: line.productId,
      available,
      requested: line.qtySent,
      short: Math.max(0, line.qtySent - available),
    };
  });
}

/** Whether any line asks for more than the store holds. */
export function hasStockShortage(checks: readonly LineStock[]): boolean {
  return checks.some((check) => check.short > 0);
}

// ------------------------------------------------------------------ receipt

/** What the distributor enters for one line. */
export type ReceiptEntry = {
  productId: string;
  qtyReceived: number;
  reason: string;
  /** '' until chosen; needed for a shortage. */
  shortageAction: ShortageAction | '';
};

/** Every line starts as received in full. */
export function defaultReceipt(items: readonly GrnItem[]): ReceiptEntry[] {
  return items.map((item) => ({
    productId: item.productId,
    qtyReceived: item.qtySent,
    reason: '',
    shortageAction: '',
  }));
}

export type ReceiptProblem = 'over' | 'reason' | 'action';

/** The problems of one line, in the order the screen shows them. */
export function receiptProblems(item: GrnItem, entry: ReceiptEntry): ReceiptProblem[] {
  if (entry.qtyReceived > item.qtySent) return ['over'];
  if (entry.qtyReceived === item.qtySent) return [];
  const problems: ReceiptProblem[] = [];
  const reason = entry.reason.trim();
  if (reason === '' || reason.length > MAX_REASON_LENGTH) problems.push('reason');
  if (entry.shortageAction === '') problems.push('action');
  return problems;
}

/** Problems by product id; empty when the receipt can be sent. */
export function receiptIssues(
  items: readonly GrnItem[],
  entries: readonly ReceiptEntry[],
): Map<string, ReceiptProblem[]> {
  const byProduct = new Map(entries.map((entry) => [entry.productId, entry]));
  const issues = new Map<string, ReceiptProblem[]>();
  for (const item of items) {
    const entry = byProduct.get(item.productId);
    const problems = entry ? receiptProblems(item, entry) : [];
    if (problems.length > 0) issues.set(item.productId, problems);
  }
  return issues;
}

export type ReceiptLinePayload = {
  productId: string;
  qtyReceived: number;
  reason?: string;
  shortageAction?: ShortageAction;
};

/** The approveGrn lines: a reason and a choice only where goods are short. */
export function toReceiptPayload(
  items: readonly GrnItem[],
  entries: readonly ReceiptEntry[],
): ReceiptLinePayload[] {
  const byProduct = new Map(entries.map((entry) => [entry.productId, entry]));
  return items.flatMap((item) => {
    const entry = byProduct.get(item.productId);
    if (!entry) return [];
    if (entry.qtyReceived >= item.qtySent) {
      return [{ productId: item.productId, qtyReceived: item.qtySent }];
    }
    return [
      {
        productId: item.productId,
        qtyReceived: entry.qtyReceived,
        reason: entry.reason.trim(),
        ...(entry.shortageAction === '' ? {} : { shortageAction: entry.shortageAction }),
      },
    ];
  });
}

/** The items as they will read once the receipt is applied, for the live discrepancy summary. */
export function applyReceipt(
  items: readonly GrnItem[],
  entries: readonly ReceiptEntry[],
): GrnItem[] {
  const byProduct = new Map(entries.map((entry) => [entry.productId, entry]));
  return items.map((item) => {
    const entry = byProduct.get(item.productId);
    if (!entry) return { ...item, qtyReceived: item.qtySent };
    const qty = Math.min(Math.max(0, entry.qtyReceived), item.qtySent);
    return {
      ...item,
      qtyReceived: qty,
      shortageAction:
        qty < item.qtySent && entry.shortageAction !== '' ? entry.shortageAction : null,
      reason: qty < item.qtySent ? entry.reason.trim() : '',
    };
  });
}

// ------------------------------------------------------------------ filters

export type StatusFilter = GrnStatus | 'all' | 'toReceive';

/** Whether the GRN is waiting for the distributor to receive it. */
export function isToReceive(grn: Grn): boolean {
  return grn.status === 'sent';
}

/** The GRNs in one status; 'toReceive' is the distributor's name for 'sent'. Text search is the table's own. */
export function filterByStatus(rows: readonly Grn[], status: StatusFilter): Grn[] {
  if (status === 'all') return [...rows];
  if (status === 'toReceive') return rows.filter(isToReceive);
  return rows.filter((grn) => grn.status === status);
}

/** How many GRNs are in each status. */
export function countByStatus(rows: readonly Grn[]): Record<GrnStatus, number> {
  const counts: Record<GrnStatus, number> = {
    draft: 0,
    sent: 0,
    approved: 0,
    rejected: 0,
    cancelled: 0,
  };
  for (const grn of rows) counts[grn.status] += 1;
  return counts;
}

/** Newest first; a draft still waiting for its server time sorts to the top. */
export function sortNewestFirst(rows: readonly Grn[]): Grn[] {
  return [...rows].sort(
    (a, b) =>
      (b.createdAt?.getTime() ?? Number.MAX_SAFE_INTEGER) -
      (a.createdAt?.getTime() ?? Number.MAX_SAFE_INTEGER),
  );
}

// ----------------------------------------------------- actions by role/status

export type GrnActionFlags = {
  canEdit: boolean;
  canSend: boolean;
  canCancel: boolean;
  canReceive: boolean;
  canReject: boolean;
};

/**
 * Which actions the screen offers. The functions check the same things; this
 * only decides which buttons to show. `direct` is the company mode.
 */
export function grnActions(
  grn: Grn,
  role: 'owner' | 'manager' | 'store' | 'distributor' | 'rep',
  direct: boolean,
): GrnActionFlags {
  const staff = role === 'owner' || role === 'manager' || role === 'store';
  const ownDistributorInDirect = role === 'distributor' && direct;
  const mayManage = staff || ownDistributorInDirect;
  return {
    canEdit: mayManage && grn.status === 'draft',
    canSend: mayManage && grn.status === 'draft',
    canCancel: staff && (grn.status === 'draft' || grn.status === 'sent'),
    canReceive: role === 'distributor' && grn.status === 'sent',
    canReject: role === 'distributor' && grn.status === 'sent',
  };
}
