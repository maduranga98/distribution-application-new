import { MAX_QUANTITY } from '../stock/limits';

export const GRN_STATUSES = ['draft', 'sent', 'approved', 'rejected', 'cancelled'] as const;
export type GrnStatus = (typeof GRN_STATUSES)[number];

/** What happens to goods the distributor did not receive. */
export const SHORTAGE_ACTIONS = ['return', 'writeOff'] as const;
export type ShortageAction = (typeof SHORTAGE_ACTIONS)[number];

/** Most product lines on one GRN. Keeps every transaction well under 500 writes. */
export const MAX_GRN_LINES = 50;
/** Largest unit price accepted, in LKR cents per base unit (Rs. 10,000,000.00). */
export const MAX_UNIT_PRICE = 1_000_000_000;
export const MAX_REASON_LENGTH = 200;
export const MAX_NOTE_LENGTH = 500;

/**
 * One product line of a GRN. Quantities are base units, prices integer LKR
 * cents per base unit. `qtyReceived`, `shortageAction` and `reason` are filled
 * in when the distributor approves.
 */
export type GrnItem = {
  productId: string;
  code: string;
  name: string;
  packSize: number;
  baseUnit: string;
  qtySent: number;
  qtyReceived: number | null;
  unitPrice: number;
  shortageAction: ShortageAction | null;
  reason: string;
};

export function isGrnStatus(value: unknown): value is GrnStatus {
  return typeof value === 'string' && (GRN_STATUSES as readonly string[]).includes(value);
}

export function isShortageAction(value: unknown): value is ShortageAction {
  return typeof value === 'string' && (SHORTAGE_ACTIONS as readonly string[]).includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeInt(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length <= max ? value : null;
}

/**
 * Reads the stored items strictly: null when the list is empty, too long, has
 * a product twice or any line is malformed. A GRN that fails this is never
 * sent, so stock is never moved on data the function does not understand.
 */
export function readItems(raw: unknown): GrnItem[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_GRN_LINES) return null;
  const seen = new Set<string>();
  const items: GrnItem[] = [];
  for (const entry of raw as unknown[]) {
    if (!isRecord(entry)) return null;
    const productId = text(entry.productId, 100);
    const name = text(entry.name, 200);
    const code = text(entry.code ?? '', 60);
    const baseUnit = text(entry.baseUnit ?? 'pcs', 20);
    if (productId === null || productId === '' || name === null || code === null) return null;
    if (baseUnit === null || seen.has(productId)) return null;
    if (!safeInt(entry.qtySent, 1, MAX_QUANTITY)) return null;
    if (!safeInt(entry.unitPrice, 0, MAX_UNIT_PRICE)) return null;
    const packSize = entry.packSize ?? 1;
    if (!safeInt(packSize, 1, 10_000)) return null;
    const received = entry.qtyReceived ?? null;
    if (received !== null && !safeInt(received, 0, MAX_QUANTITY)) return null;
    const action = entry.shortageAction ?? null;
    if (action !== null && !isShortageAction(action)) return null;
    const reason = text(entry.reason ?? '', MAX_REASON_LENGTH);
    if (reason === null) return null;
    seen.add(productId);
    items.push({
      productId,
      code,
      name,
      packSize,
      baseUnit,
      qtySent: entry.qtySent,
      qtyReceived: received,
      unitPrice: entry.unitPrice,
      shortageAction: action,
      reason,
    });
  }
  return items;
}

/** The totals shown on a GRN after the distributor has counted the goods. */
export type Discrepancy = {
  hasDiscrepancy: boolean;
  /** Lines where less arrived than was sent. */
  shortLines: number;
  qtySent: number;
  qtyReceived: number;
  qtyShort: number;
  qtyReturned: number;
  qtyWrittenOff: number;
  /** Value of the shortage at the GRN unit prices, in cents. */
  valueShort: number;
};

/** Pure: the discrepancy summary of items whose qtyReceived is set. */
export function summariseDiscrepancy(items: readonly GrnItem[]): Discrepancy {
  let shortLines = 0;
  let qtySent = 0;
  let qtyReceived = 0;
  let qtyShort = 0;
  let qtyReturned = 0;
  let qtyWrittenOff = 0;
  let valueShort = 0;
  for (const item of items) {
    const received = item.qtyReceived ?? item.qtySent;
    const short = item.qtySent - received;
    qtySent += item.qtySent;
    qtyReceived += received;
    if (short > 0) {
      shortLines += 1;
      qtyShort += short;
      valueShort += short * item.unitPrice;
      if (item.shortageAction === 'return') qtyReturned += short;
      if (item.shortageAction === 'writeOff') qtyWrittenOff += short;
    }
  }
  return {
    hasDiscrepancy: shortLines > 0,
    shortLines,
    qtySent,
    qtyReceived,
    qtyShort,
    qtyReturned,
    qtyWrittenOff,
    valueShort,
  };
}
