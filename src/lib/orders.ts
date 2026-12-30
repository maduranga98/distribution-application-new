/**
 * Orders as the dashboard reads and drafts them: the stored order, its
 * tabs, totals, the timeline, the local draft and stock availability.
 *
 * Quantities are base units; money is integer LKR cents per base unit. Orders
 * are written only by Cloud Functions (placeOrder, advanceOrder), so
 * everything here reads tolerantly and never writes.
 */

import type { MessageKey } from './i18n';
import { isBaseUnit, DEFAULT_BASE_UNIT, MAX_QUANTITY, type BaseUnit } from './units';
import { isClosed, isOrderStatus, type OrderStatus } from './orderFlow';
import { isRecord, readBool, readDate, readInt, readText } from './readers';

export { ORDER_STATUSES, type OrderStatus } from './orderFlow';

/** Most product lines on one order; the same limit as the functions. */
export const MAX_ORDER_LINES = 50;
export const MAX_NOTES_LENGTH = 500;
export const MAX_REASON_LENGTH = 200;

export const ORDER_STATUS_KEYS: Record<OrderStatus, MessageKey> = {
  placed: 'orders.status.placed',
  accepted: 'orders.status.accepted',
  sent_to_store: 'orders.status.sent_to_store',
  set: 'orders.status.set',
  billed: 'orders.status.billed',
  dispatched: 'orders.status.dispatched',
  grn_approved: 'orders.status.grn_approved',
  cancelled: 'orders.status.cancelled',
  rejected: 'orders.status.rejected',
};

export const ORDER_STATUS_TONES: Record<
  OrderStatus,
  'neutral' | 'accent' | 'success' | 'warning' | 'danger'
> = {
  placed: 'warning',
  accepted: 'accent',
  sent_to_store: 'accent',
  set: 'accent',
  billed: 'accent',
  dispatched: 'accent',
  grn_approved: 'success',
  cancelled: 'neutral',
  rejected: 'danger',
};

// ------------------------------------------------------------------ reading

export type OrderItem = {
  productId: string;
  code: string;
  name: string;
  packSize: number;
  baseUnit: BaseUnit;
  vatApplicable: boolean;
  qtyOrdered: number;
  qtyAccepted: number | null;
  qtySet: number | null;
  /** LKR cents per base unit, fixed when the order was placed. */
  unitPrice: number;
};

export type HistoryEntry = {
  status: OrderStatus;
  /** The user id, or 'system'. */
  by: string;
  at: Date | null;
  note: string;
};

export type SetDifference = {
  productId: string;
  name: string;
  qtyAccepted: number;
  qtySet: number;
};

export type Order = {
  id: string;
  orderNo: string;
  distributorId: string;
  distributorName: string;
  status: OrderStatus;
  items: OrderItem[];
  notes: string;
  /** Value of the latest quantities at the order's prices, before VAT, in cents. */
  total: number;
  storeId: string | null;
  billId: string | null;
  grnId: string | null;
  history: HistoryEntry[];
  setDifferences: SetDifference[];
  vehicleNo: string;
  driverName: string;
  driverPhone: string;
  /** YYYY-MM-DD, blank when none was given. */
  expectedDate: string;
  dispatchNote: string;
  createdBy: string;
  createdAt: Date | null;
  updatedAt: Date | null;
};

function readNullableInt(source: Record<string, unknown>, key: string): number | null {
  const value = source[key];
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
}

function readId(source: Record<string, unknown>, key: string): string | null {
  const value = readText(source, key);
  return value === '' ? null : value;
}

function parseItem(raw: unknown): OrderItem | null {
  if (!isRecord(raw)) return null;
  const productId = readText(raw, 'productId');
  if (productId === '') return null;
  const unit = raw.baseUnit;
  return {
    productId,
    code: readText(raw, 'code'),
    name: readText(raw, 'name'),
    packSize: Math.max(1, readInt(raw, 'packSize', 1)),
    baseUnit: isBaseUnit(unit) ? unit : DEFAULT_BASE_UNIT,
    vatApplicable: readBool(raw, 'vatApplicable', true),
    qtyOrdered: readInt(raw, 'qtyOrdered'),
    qtyAccepted: readNullableInt(raw, 'qtyAccepted'),
    qtySet: readNullableInt(raw, 'qtySet'),
    unitPrice: readInt(raw, 'unitPrice'),
  };
}

function parseHistory(raw: unknown): HistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[]).flatMap((entry) => {
    if (!isRecord(entry) || !isOrderStatus(entry.status)) return [];
    return [
      {
        status: entry.status,
        by: readText(entry, 'by'),
        at: readDate(entry, 'at'),
        note: readText(entry, 'note'),
      },
    ];
  });
}

function parseDifferences(raw: unknown): SetDifference[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[]).flatMap((entry) => {
    if (!isRecord(entry)) return [];
    return [
      {
        productId: readText(entry, 'productId'),
        name: readText(entry, 'name'),
        qtyAccepted: readInt(entry, 'qtyAccepted'),
        qtySet: readInt(entry, 'qtySet'),
      },
    ];
  });
}

/** Reads an order document tolerantly; missing fields take safe defaults. */
export function parseOrder(id: string, raw: unknown): Order {
  const data = isRecord(raw) ? raw : {};
  const status = data.status;
  const dispatch = isRecord(data.dispatch) ? data.dispatch : {};
  return {
    id,
    orderNo: readText(data, 'orderNo') || id,
    distributorId: readText(data, 'distributorId'),
    distributorName: readText(data, 'distributorName'),
    status: isOrderStatus(status) ? status : 'placed',
    items: Array.isArray(data.items)
      ? (data.items as unknown[]).flatMap((item) => parseItem(item) ?? [])
      : [],
    notes: readText(data, 'notes'),
    total: readInt(data, 'total'),
    storeId: readId(data, 'storeId'),
    billId: readId(data, 'billId'),
    grnId: readId(data, 'grnId'),
    history: parseHistory(data.statusHistory),
    setDifferences: parseDifferences(data.setDifferences),
    vehicleNo: readText(dispatch, 'vehicleNo'),
    driverName: readText(dispatch, 'driverName'),
    driverPhone: readText(dispatch, 'driverPhone'),
    expectedDate: readText(dispatch, 'expectedDate'),
    dispatchNote: readText(dispatch, 'note'),
    createdBy: readText(data, 'createdBy'),
    createdAt: readDate(data, 'createdAt'),
    updatedAt: readDate(data, 'updatedAt'),
  };
}

// ------------------------------------------------------------------- totals

/** The quantity a line stands at: set, else accepted, else ordered. */
export function currentQty(item: OrderItem): number {
  return item.qtySet ?? item.qtyAccepted ?? item.qtyOrdered;
}

/** The value of `qty` base units at the line's price, in cents. */
export function lineValue(qty: number, unitPrice: number): number {
  return qty * unitPrice;
}

/** Value of the latest quantities, before VAT. */
export function orderTotal(items: readonly OrderItem[]): number {
  return items.reduce((sum, item) => sum + lineValue(currentQty(item), item.unitPrice), 0);
}

/** Value of the quantities originally ordered, before VAT. */
export function orderedTotal(items: readonly OrderItem[]): number {
  return items.reduce((sum, item) => sum + lineValue(item.qtyOrdered, item.unitPrice), 0);
}

/** Whether the company changed any quantity (accepted below ordered, or set below accepted). */
export function hasReducedLines(items: readonly OrderItem[]): boolean {
  return items.some(
    (item) =>
      (item.qtyAccepted !== null && item.qtyAccepted < item.qtyOrdered) ||
      (item.qtySet !== null && item.qtySet < (item.qtyAccepted ?? item.qtyOrdered)),
  );
}

// --------------------------------------------------------------------- tabs

export const ORDER_TABS = [
  'open',
  'all',
  'placed',
  'accepted',
  'sent_to_store',
  'set',
  'billed',
  'dispatched',
  'grn_approved',
  'closed',
] as const;
export type OrderTab = (typeof ORDER_TABS)[number];

export function isOrderTab(value: unknown): value is OrderTab {
  return typeof value === 'string' && (ORDER_TABS as readonly string[]).includes(value);
}

export const ORDER_TAB_KEYS: Record<OrderTab, MessageKey> = {
  open: 'orders.tab.open',
  all: 'orders.tab.all',
  placed: 'orders.tab.placed',
  accepted: 'orders.tab.accepted',
  sent_to_store: 'orders.tab.sent_to_store',
  set: 'orders.tab.set',
  billed: 'orders.tab.billed',
  dispatched: 'orders.tab.dispatched',
  grn_approved: 'orders.tab.grn_approved',
  closed: 'orders.tab.closed',
};

/** The tab of one status. Cancelled and rejected orders share one. */
export function tabOf(status: OrderStatus): Exclude<OrderTab, 'all' | 'open'> {
  return status === 'cancelled' || status === 'rejected' ? 'closed' : status;
}

export function matchesTab(tab: OrderTab, status: OrderStatus): boolean {
  if (tab === 'open') return !isClosed(status);
  return tab === 'all' || tabOf(status) === tab;
}

export function filterByTab(orders: readonly Order[], tab: OrderTab): Order[] {
  return orders.filter((order) => matchesTab(tab, order.status));
}

export function countByTab(orders: readonly Order[]): Record<OrderTab, number> {
  const counts = Object.fromEntries(ORDER_TABS.map((tab) => [tab, 0])) as Record<OrderTab, number>;
  counts.all = orders.length;
  for (const order of orders) {
    counts[tabOf(order.status)] += 1;
    if (!isClosed(order.status)) counts.open += 1;
  }
  return counts;
}

/** The tabs a role sees, in order. The store role works from the pick step onward. */
export function tabsFor(role: string): OrderTab[] {
  if (role === 'store') return ['sent_to_store', 'set', 'billed', 'dispatched', 'all'];
  return ORDER_TABS.filter((tab) => tab !== 'open' || role === 'owner' || role === 'manager');
}

/**
 * The tab a role lands on: the owner and manager on every order still in
 * progress, so an order stays in view as it moves along; the store on what to
 * pick.
 */
export function defaultTab(role: string): OrderTab {
  if (role === 'owner' || role === 'manager') return 'open';
  if (role === 'store') return 'sent_to_store';
  return 'all';
}

export function sortNewestFirst(orders: readonly Order[]): Order[] {
  return [...orders].sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
}

// ----------------------------------------------------------------- timeline

/** The path a healthy order takes. */
export const MAIN_FLOW: readonly OrderStatus[] = [
  'placed',
  'accepted',
  'sent_to_store',
  'set',
  'billed',
  'dispatched',
  'grn_approved',
];

export type TimelineState = 'done' | 'current' | 'upcoming' | 'closed';

export type TimelineStep = {
  status: OrderStatus;
  state: TimelineState;
  at: Date | null;
  by: string;
  note: string;
};

/**
 * The steps of an order's timeline. An open order shows the whole path, with
 * what has happened filled in from its history and what is still to come
 * greyed out. A cancelled or rejected order shows only the steps it reached,
 * ending in the closing step.
 */
export function buildTimeline(order: Pick<Order, 'status' | 'history'>): TimelineStep[] {
  const latest = new Map<OrderStatus, HistoryEntry>();
  for (const entry of order.history) latest.set(entry.status, entry);
  const step = (status: OrderStatus, state: TimelineState): TimelineStep => {
    const entry = latest.get(status);
    return { status, state, at: entry?.at ?? null, by: entry?.by ?? '', note: entry?.note ?? '' };
  };

  if (order.status === 'cancelled' || order.status === 'rejected') {
    const reached = MAIN_FLOW.filter((status) => latest.has(status));
    return [...reached.map((status) => step(status, 'done')), step(order.status, 'closed')];
  }
  const position = MAIN_FLOW.indexOf(order.status);
  return MAIN_FLOW.map((status, index) =>
    step(status, index < position ? 'done' : index === position ? 'current' : 'upcoming'),
  );
}

// ------------------------------------------------------------------- drafts

export type DraftLine = { productId: string; qty: number };

/**
 * An order being prepared. It lives in the browser only (see data/orderDraft),
 * so it can be built offline; `clientRef` identifies the one submit, so a
 * retry after a dropped connection places a single order.
 */
export type OrderDraft = {
  distributorId: string;
  notes: string;
  lines: DraftLine[];
  clientRef: string;
  /** Milliseconds since the epoch. */
  savedAt: number;
};

export function emptyDraft(distributorId: string, clientRef: string, now: number): OrderDraft {
  return { distributorId, notes: '', lines: [], clientRef, savedAt: now };
}

export function isDraftEmpty(draft: Pick<OrderDraft, 'notes' | 'lines'>): boolean {
  return draft.lines.length === 0 && draft.notes.trim() === '';
}

/** Where a user's draft is kept. One draft per user and distributor. */
export function draftKey(companyId: string, uid: string, distributorId: string): string {
  return `order-draft:${companyId}:${uid}:${distributorId || '-'}`;
}

/** Reads a stored draft. Anything unreadable is dropped rather than shown half-way. */
export function parseDraft(text: string | null): OrderDraft | null {
  if (!text) return null;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;
  const clientRef = readText(data, 'clientRef');
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(clientRef)) return null;
  const seen = new Set<string>();
  const lines: DraftLine[] = [];
  for (const entry of Array.isArray(data.lines) ? (data.lines as unknown[]) : []) {
    if (!isRecord(entry)) continue;
    const productId = readText(entry, 'productId');
    const qty = readInt(entry, 'qty');
    if (productId === '' || seen.has(productId) || qty < 0 || qty > MAX_QUANTITY) continue;
    seen.add(productId);
    lines.push({ productId, qty });
    if (lines.length === MAX_ORDER_LINES) break;
  }
  return {
    distributorId: readText(data, 'distributorId'),
    notes: readText(data, 'notes').slice(0, MAX_NOTES_LENGTH),
    lines,
    clientRef,
    savedAt: readInt(data, 'savedAt'),
  };
}

export function serializeDraft(draft: OrderDraft): string {
  return JSON.stringify(draft);
}

/** Adds a product with quantity 0, or leaves the draft alone if it is already there. */
export function addDraftLine(draft: OrderDraft, productId: string, now: number): OrderDraft {
  if (draft.lines.some((line) => line.productId === productId)) return draft;
  if (draft.lines.length >= MAX_ORDER_LINES) return draft;
  return { ...draft, lines: [...draft.lines, { productId, qty: 0 }], savedAt: now };
}

export function setDraftQty(
  draft: OrderDraft,
  productId: string,
  qty: number,
  now: number,
): OrderDraft {
  return {
    ...draft,
    lines: draft.lines.map((line) => (line.productId === productId ? { ...line, qty } : line)),
    savedAt: now,
  };
}

export function removeDraftLine(draft: OrderDraft, productId: string, now: number): OrderDraft {
  return {
    ...draft,
    lines: draft.lines.filter((line) => line.productId !== productId),
    savedAt: now,
  };
}

export type DraftProblem = 'noLines' | 'zeroQty' | 'tooMany' | 'notesTooLong';

/** What stops a draft being submitted. An empty list means it can go. */
export function draftProblems(draft: Pick<OrderDraft, 'lines' | 'notes'>): DraftProblem[] {
  const problems: DraftProblem[] = [];
  if (draft.lines.length === 0) problems.push('noLines');
  if (draft.lines.some((line) => line.qty < 1)) problems.push('zeroQty');
  if (draft.lines.length > MAX_ORDER_LINES) problems.push('tooMany');
  if (draft.notes.length > MAX_NOTES_LENGTH) problems.push('notesTooLong');
  return problems;
}

/** The request body of placeOrder for a draft. The server works out every price itself. */
export function placePayload(draft: OrderDraft, distributorId: string | null) {
  return {
    ...(distributorId ? { distributorId } : {}),
    clientRef: draft.clientRef,
    notes: draft.notes.trim(),
    lines: draft.lines.map((line) => ({ productId: line.productId, qty: line.qty })),
  };
}

// ----------------------------------------------------------- availability

export type Availability = {
  onHand: number;
  reserved: number;
  /** On hand less reserved; may be negative when negative stock is allowed. */
  available: number;
};

/**
 * On hand, reserved and available per product for one store. `onHand` is the
 * store balance of each product and `reserved` the reservedTotals of the same
 * store, both keyed by product id.
 */
export function availabilityByProduct(
  onHand: ReadonlyMap<string, number>,
  reserved: ReadonlyMap<string, number>,
): Map<string, Availability> {
  const result = new Map<string, Availability>();
  for (const productId of new Set([...onHand.keys(), ...reserved.keys()])) {
    const hand = onHand.get(productId) ?? 0;
    const held = reserved.get(productId) ?? 0;
    result.set(productId, { onHand: hand, reserved: held, available: hand - held });
  }
  return result;
}

export type LineShortage = { productId: string; requested: number; available: number };

/** The lines that ask for more than is available; used to warn before accepting. */
export function acceptShortages(
  lines: readonly { productId: string; qty: number }[],
  availability: ReadonlyMap<string, Availability>,
): LineShortage[] {
  return lines.flatMap((line) => {
    if (line.qty <= 0) return [];
    const available = availability.get(line.productId)?.available ?? 0;
    return line.qty > available
      ? [{ productId: line.productId, requested: line.qty, available: Math.max(0, available) }]
      : [];
  });
}

// ---------------------------------------------------------------- pick list

export type PickLine = {
  productId: string;
  code: string;
  name: string;
  packSize: number;
  baseUnit: BaseUnit;
  qty: number;
  qtySet: number | null;
  location: string;
  locationName: string;
};

export type PickList = {
  id: string;
  orderId: string;
  orderNo: string;
  distributorName: string;
  storeId: string;
  status: 'open' | 'done' | 'cancelled';
  lines: PickLine[];
  createdAt: Date | null;
};

export function parsePickList(id: string, raw: unknown): PickList {
  const data = isRecord(raw) ? raw : {};
  const status = readText(data, 'status');
  const lines = Array.isArray(data.lines) ? (data.lines as unknown[]) : [];
  return {
    id,
    orderId: readText(data, 'orderId') || id,
    orderNo: readText(data, 'orderNo'),
    distributorName: readText(data, 'distributorName'),
    storeId: readText(data, 'storeId'),
    status: status === 'done' || status === 'cancelled' ? status : 'open',
    lines: lines.flatMap((entry) => {
      if (!isRecord(entry)) return [];
      const productId = readText(entry, 'productId');
      if (productId === '') return [];
      const unit = entry.baseUnit;
      return [
        {
          productId,
          code: readText(entry, 'code'),
          name: readText(entry, 'name'),
          packSize: Math.max(1, readInt(entry, 'packSize', 1)),
          baseUnit: isBaseUnit(unit) ? unit : DEFAULT_BASE_UNIT,
          qty: readInt(entry, 'qty'),
          qtySet: readNullableInt(entry, 'qtySet'),
          location: readText(entry, 'location'),
          locationName: readText(entry, 'locationName'),
        },
      ];
    }),
    createdAt: readDate(data, 'createdAt'),
  };
}

export type PickGroup = { location: string; locationName: string; lines: PickLine[] };

/** The lines grouped by location, each group in product-code order. */
export function groupByLocation(lines: readonly PickLine[]): PickGroup[] {
  const groups = new Map<string, PickGroup>();
  for (const line of lines) {
    const group = groups.get(line.location) ?? {
      location: line.location,
      locationName: line.locationName,
      lines: [],
    };
    group.lines.push(line);
    groups.set(line.location, group);
  }
  return [...groups.values()]
    .map((group) => ({
      ...group,
      lines: [...group.lines].sort(
        (a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name),
      ),
    }))
    .sort((a, b) => a.locationName.localeCompare(b.locationName));
}

/**
 * The quantities to send to confirmSet: what was entered for each line, or the
 * full quantity to pick where nothing was entered.
 */
export function setPayload(
  lines: readonly PickLine[],
  entered: ReadonlyMap<string, number>,
): { productId: string; qtySet: number }[] {
  return lines.map((line) => ({
    productId: line.productId,
    qtySet: entered.get(line.productId) ?? line.qty,
  }));
}

/** Problems with the set quantities: one over the quantity to pick, or nothing set at all. */
export function setProblems(
  lines: readonly PickLine[],
  payload: readonly { productId: string; qtySet: number }[],
): ('over' | 'none')[] {
  const problems: ('over' | 'none')[] = [];
  const quantities = new Map(lines.map((line) => [line.productId, line.qty]));
  if (payload.some((line) => line.qtySet > (quantities.get(line.productId) ?? 0))) {
    problems.push('over');
  }
  if (!payload.some((line) => line.qtySet > 0)) problems.push('none');
  return problems;
}
