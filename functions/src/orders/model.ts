import { MAX_QUANTITY } from '../stock/limits';

export const ORDER_STATUSES = [
  'placed',
  'accepted',
  'sent_to_store',
  'set',
  'billed',
  'dispatched',
  'grn_approved',
  'cancelled',
  'rejected',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === 'string' && (ORDER_STATUSES as readonly string[]).includes(value);
}

/** Most product lines on one order. Keeps every transaction, and the GRN built from it, small. */
export const MAX_ORDER_LINES = 50;
export const MAX_NOTE_LENGTH = 500;
export const MAX_REASON_LENGTH = 200;
/** Largest unit price accepted, in LKR cents per base unit (Rs. 10,000,000.00). */
export const MAX_UNIT_PRICE = 1_000_000_000;
/** Largest order value, in LKR cents (Rs. 10,000,000,000.00); keeps all integer maths exact. */
export const MAX_ORDER_TOTAL = 1_000_000_000_000;

/**
 * One product line. Quantities are base units, prices integer LKR cents per
 * base unit. `qtyAccepted` is null until the company accepts the order and
 * `qtySet` is null until the store has set the goods aside. The code, name,
 * pack size, unit and VAT flag are copied from the product when the order is
 * placed, so later product edits never change an order.
 */
export type OrderItem = {
  productId: string;
  code: string;
  name: string;
  packSize: number;
  baseUnit: string;
  vatApplicable: boolean;
  qtyOrdered: number;
  qtyAccepted: number | null;
  qtySet: number | null;
  unitPrice: number;
};

export type StatusEntry = {
  status: OrderStatus;
  by: string;
  at: FirebaseFirestore.Timestamp;
  note: string;
};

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
 * a product twice or any line is malformed. An order that fails this is never
 * advanced, so stock is never reserved on data the function does not understand.
 */
export function readItems(raw: unknown): OrderItem[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_ORDER_LINES) return null;
  const seen = new Set<string>();
  const items: OrderItem[] = [];
  for (const entry of raw as unknown[]) {
    if (!isRecord(entry)) return null;
    const productId = text(entry.productId, 100);
    const name = text(entry.name, 200);
    const code = text(entry.code ?? '', 60);
    const baseUnit = text(entry.baseUnit ?? 'pcs', 20);
    if (productId === null || productId === '' || name === null || code === null) return null;
    if (baseUnit === null || seen.has(productId)) return null;
    if (!safeInt(entry.qtyOrdered, 1, MAX_QUANTITY)) return null;
    if (!safeInt(entry.unitPrice, 0, MAX_UNIT_PRICE)) return null;
    const packSize = entry.packSize ?? 1;
    if (!safeInt(packSize, 1, 10_000)) return null;
    const accepted = entry.qtyAccepted ?? null;
    if (accepted !== null && !safeInt(accepted, 0, MAX_QUANTITY)) return null;
    const set = entry.qtySet ?? null;
    if (set !== null && !safeInt(set, 0, MAX_QUANTITY)) return null;
    seen.add(productId);
    items.push({
      productId,
      code,
      name,
      packSize,
      baseUnit,
      vatApplicable: entry.vatApplicable !== false,
      qtyOrdered: entry.qtyOrdered,
      qtyAccepted: accepted,
      qtySet: set,
      unitPrice: entry.unitPrice,
    });
  }
  return items;
}

/** The quantity a line currently stands at: set, else accepted, else ordered. */
export function currentQty(item: OrderItem): number {
  return item.qtySet ?? item.qtyAccepted ?? item.qtyOrdered;
}

/** Value of the latest quantities at the order's unit prices, before VAT. Null if it overflows. */
export function orderValue(items: readonly OrderItem[]): number | null {
  let total = 0;
  for (const item of items) {
    const line = currentQty(item) * item.unitPrice;
    if (!Number.isSafeInteger(line)) return null;
    total += line;
    if (!Number.isSafeInteger(total) || total > MAX_ORDER_TOTAL) return null;
  }
  return total;
}
