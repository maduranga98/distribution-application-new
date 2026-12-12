import {
  FieldValue,
  Timestamp,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import type { BillInputLine } from '../billing/calc';
import { issueBill } from '../billing/issue';
import { runSendGrn, type SendDeps } from '../grn/handlers';
import { normalizeLkMobile } from '../sms/phone';
import { MAX_QUANTITY } from '../stock/limits';
import {
  MAX_ORDER_LINES,
  MAX_REASON_LENGTH,
  isOrderStatus,
  orderValue,
  readItems,
  type OrderItem,
  type OrderStatus,
  type StatusEntry,
} from './model';
import { notifyOrderEvent, type OrderFacts } from './notify';
import {
  applyDelta,
  heldQty,
  isHolding,
  isReservationStatus,
  planSet,
  releaseDeltas,
  reservationShortages,
  type Held,
} from './reservation';
import { checkAction, type OrderAction } from './transitions';

/**
 * advanceOrder: the only way an order's status changes. Each action checks the
 * caller's role and the order's current status against the table in
 * transitions.ts, then does its whole job in one Firestore transaction: the
 * status change, its history entry, the reservations, the pick list and the
 * bill either all happen or none does. Each action is safe to repeat: a second
 * call on an order already in the target status changes nothing.
 *
 * Dispatch is the one action that spans two transactions, because the GRN
 * functions run their own: it prepares a draft GRN, sends it through
 * runSendGrn, then moves the order. Every step can be repeated, so a dispatch
 * that failed half way is finished by calling it again.
 */

export type OrderActionResult = {
  orderId: string;
  orderNo: string;
  status: OrderStatus;
  /** True when the order was already in this status and nothing was changed. */
  alreadyDone: boolean;
  billId?: string;
  billNo?: string;
  grnId?: string;
  grnNo?: string;
};

const ID = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const requiredReason = z.string().trim().min(1).max(MAX_REASON_LENGTH);

const advanceSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('accept'),
    orderId: ID,
    storeId: ID,
    reason: z.string().trim().max(MAX_REASON_LENGTH).default(''),
    lines: z
      .array(z.object({ productId: ID, qtyAccepted: z.number().int().min(0).max(MAX_QUANTITY) }))
      .max(MAX_ORDER_LINES)
      .optional(),
  }),
  z.object({ action: z.literal('sendToStore'), orderId: ID }),
  z.object({
    action: z.literal('confirmSet'),
    orderId: ID,
    note: z.string().trim().max(MAX_REASON_LENGTH).default(''),
    lines: z
      .array(z.object({ productId: ID, qtySet: z.number().int().min(0).max(MAX_QUANTITY) }))
      .min(1)
      .max(MAX_ORDER_LINES),
  }),
  z.object({
    action: z.literal('bill'),
    orderId: ID,
    /** Go ahead although the bill takes the distributor over its credit limit. */
    creditOverride: z.object({ reason: requiredReason }).optional(),
  }),
  z.object({
    action: z.literal('dispatch'),
    orderId: ID,
    vehicleNo: z.string().trim().min(1).max(40),
    driverName: z.string().trim().min(1).max(80),
    /** A Sri Lankan mobile number, stored as +947XXXXXXXX; blank when not given. */
    driverPhone: z
      .string()
      .trim()
      .max(30)
      .refine((value) => value === '' || normalizeLkMobile(value) !== null, {
        message: 'The driver phone is not a valid Sri Lankan mobile number.',
      })
      .transform((value) => (value === '' ? '' : (normalizeLkMobile(value) ?? '')))
      .default(''),
    /** The day the goods are expected, as YYYY-MM-DD; blank when not given. */
    expectedDate: z
      .string()
      .trim()
      .regex(/^(\d{4}-\d{2}-\d{2})?$/)
      .default(''),
    note: z.string().trim().max(300).default(''),
  }),
  z.object({ action: z.literal('reject'), orderId: ID, reason: requiredReason }),
  z.object({ action: z.literal('cancel'), orderId: ID, reason: requiredReason }),
]);
type AdvanceInput = z.infer<typeof advanceSchema>;
type Input<A extends OrderAction> = Extract<AdvanceInput, { action: A }>;

// ------------------------------------------------------------------ helpers

function invalid(message: string, details?: Record<string, unknown>): HttpsError {
  return new HttpsError('invalid-argument', message, details);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export type StoredOrder = {
  status: OrderStatus;
  orderNo: string;
  distributorId: string;
  distributorName: string;
  storeId: string | null;
  billId: string | null;
  grnId: string | null;
  items: OrderItem[];
  history: StatusEntry[];
};

function nullableId(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

export function readStoredOrder(snap: DocumentSnapshot): StoredOrder {
  const status: unknown = snap.get('status');
  const items = readItems(snap.get('items'));
  if (!isOrderStatus(status) || !items) {
    throw new HttpsError('failed-precondition', 'The order is damaged and cannot be advanced.', {
      code: 'damaged_order',
    });
  }
  const history: unknown = snap.get('statusHistory');
  return {
    status,
    orderNo: text(snap.get('orderNo')),
    distributorId: text(snap.get('distributorId')),
    distributorName: text(snap.get('distributorName')),
    storeId: nullableId(snap.get('storeId')),
    billId: nullableId(snap.get('billId')),
    grnId: nullableId(snap.get('grnId')),
    items,
    history: Array.isArray(history) ? (history as StatusEntry[]) : [],
  };
}

function factsOf(orderId: string, order: StoredOrder, items: readonly OrderItem[]): OrderFacts {
  return {
    id: orderId,
    orderNo: order.orderNo,
    distributorId: order.distributorId,
    distributorName: order.distributorName,
    lineCount: items.length,
  };
}

function historyWith(
  order: StoredOrder,
  status: OrderStatus,
  by: string,
  note: string,
): StatusEntry[] {
  return [...order.history, { status, by, at: Timestamp.now(), note }];
}

function wrongStatus(status: OrderStatus, action: OrderAction): HttpsError {
  return new HttpsError(
    'failed-precondition',
    `An order that is ${status} cannot be ${action}ed.`,
    {
      code: 'wrong_status',
      status,
      action,
    },
  );
}

function result(
  orderId: string,
  order: StoredOrder,
  status: OrderStatus,
  alreadyDone: boolean,
  extra: Partial<OrderActionResult> = {},
): OrderActionResult {
  return { orderId, orderNo: order.orderNo, status, alreadyDone, ...extra };
}

function reservationId(orderId: string, productId: string): string {
  return `${orderId}_${productId}`;
}

function totalId(storeId: string, productId: string): string {
  return `${storeId}_${productId}`;
}

type Ctx = {
  tx: Transaction;
  db: Firestore;
  companyRef: DocumentReference;
  orderRef: DocumentReference;
  orderId: string;
  order: StoredOrder;
  company: DocumentSnapshot;
  caller: Caller;
};

type Change = { update: Record<string, unknown>; note: string; extra?: Partial<OrderActionResult> };

function qtyOf(snap: DocumentSnapshot, field: string): number {
  const value: unknown = snap.get(field);
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : 0;
}

type HeldReservation = Held & { storeId: string; ref: DocumentReference };

/** The reservations of an order, as stored. */
async function readReservations(ctx: Ctx): Promise<HeldReservation[]> {
  const snap = await ctx.tx.get(
    ctx.companyRef.collection('reservations').where('orderId', '==', ctx.orderId),
  );
  return snap.docs.flatMap((doc) => {
    const status: unknown = doc.get('status');
    const productId = text(doc.get('productId'));
    const storeId = text(doc.get('storeId'));
    if (!isReservationStatus(status) || productId === '' || storeId === '') return [];
    return [{ productId, storeId, qty: qtyOf(doc, 'qty'), status, ref: doc.ref }];
  });
}

/** The reserved total of each (store, product) pair, keyed by its document id. */
async function readTotals(
  ctx: Ctx,
  pairs: readonly { storeId: string; productId: string }[],
): Promise<Map<string, number>> {
  const ids = [...new Set(pairs.map((pair) => totalId(pair.storeId, pair.productId)))];
  if (ids.length === 0) return new Map();
  const snaps = await ctx.tx.getAll(
    ...ids.map((id) => ctx.companyRef.collection('reservedTotals').doc(id)),
  );
  return new Map(snaps.map((snap, index) => [ids[index] as string, qtyOf(snap, 'qty')]));
}

/**
 * Ends every reservation of the order that still holds stock: the reservation
 * takes `status`, and its quantity leaves the reserved total of its store and
 * product. Reads first, then writes, as a transaction requires.
 */
async function endReservations(ctx: Ctx, status: 'released' | 'dispatched'): Promise<void> {
  const holding = (await readReservations(ctx)).filter((item) => isHolding(item.status));
  const totals = await readTotals(ctx, holding);
  const deltas = releaseDeltas(holding);
  for (const item of holding) {
    ctx.tx.set(
      item.ref,
      { qty: 0, status, updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
    const delta = deltas.get(item.productId);
    if (delta === undefined) continue;
    const id = totalId(item.storeId, item.productId);
    ctx.tx.set(
      ctx.companyRef.collection('reservedTotals').doc(id),
      {
        storeId: item.storeId,
        productId: item.productId,
        qty: applyDelta(totals.get(id) ?? 0, delta),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    deltas.delete(item.productId);
  }
}

// ------------------------------------------------------------------- accept

async function accept(ctx: Ctx, input: Input<'accept'>): Promise<Change> {
  const { tx, companyRef, order, orderId } = ctx;
  const requested = new Map<string, number>();
  for (const line of input.lines ?? []) {
    if (requested.has(line.productId)) throw invalid('A product can only appear once.');
    requested.set(line.productId, line.qtyAccepted);
  }
  for (const productId of requested.keys()) {
    if (!order.items.some((item) => item.productId === productId)) {
      throw invalid('A line does not belong to this order.');
    }
  }
  const accepted = order.items.map((item) => ({
    ...item,
    qtyAccepted: requested.get(item.productId) ?? item.qtyOrdered,
  }));
  if (accepted.some((item) => (item.qtyAccepted as number) > item.qtyOrdered)) {
    throw invalid('A line cannot be accepted for more than was ordered.', { code: 'over_ordered' });
  }
  const lines = accepted.filter((item) => (item.qtyAccepted as number) > 0);
  if (lines.length === 0) {
    throw invalid('Accept at least one line, or reject the order.', { code: 'nothing_accepted' });
  }
  const reduced = accepted.some((item) => (item.qtyAccepted as number) < item.qtyOrdered);
  if (reduced && input.reason === '') {
    throw invalid('Give a reason for reducing quantities.', { code: 'reason_required' });
  }

  const storeRef = companyRef.collection('stores').doc(input.storeId);
  const balanceRefs = lines.map((item) =>
    companyRef.collection('stockBalances').doc(`store_${input.storeId}_${item.productId}`),
  );
  const totalRefs = lines.map((item) =>
    companyRef.collection('reservedTotals').doc(totalId(input.storeId, item.productId)),
  );
  const [storeSnap, balanceSnaps, totalSnaps] = await Promise.all([
    tx.get(storeRef),
    tx.getAll(...balanceRefs),
    tx.getAll(...totalRefs),
  ]);
  if (!storeSnap.exists || storeSnap.get('active') === false) {
    throw new HttpsError('failed-precondition', 'The store is missing or inactive.', {
      code: 'inactive_store',
    });
  }

  const onHand = new Map(
    lines.map((item, index) => [
      item.productId,
      qtyOf(balanceSnaps[index] as DocumentSnapshot, 'qty'),
    ]),
  );
  const reserved = new Map(
    lines.map((item, index) => [
      item.productId,
      qtyOf(totalSnaps[index] as DocumentSnapshot, 'qty'),
    ]),
  );
  const allowNegative = ctx.company.get('settings.allowNegativeStock') === true;
  const shortages = reservationShortages(
    lines.map((item) => ({
      productId: item.productId,
      name: item.name,
      qty: item.qtyAccepted as number,
    })),
    onHand,
    reserved,
    allowNegative,
  );
  if (shortages.length > 0) {
    throw new HttpsError('failed-precondition', 'The store does not have enough available stock.', {
      code: 'insufficient_stock',
      shortages,
    });
  }

  for (const [index, item] of lines.entries()) {
    const qty = item.qtyAccepted as number;
    tx.set(companyRef.collection('reservations').doc(reservationId(orderId, item.productId)), {
      orderId,
      orderNo: order.orderNo,
      distributorId: order.distributorId,
      productId: item.productId,
      storeId: input.storeId,
      qty,
      qtyReserved: qty,
      status: 'reserved',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.set(
      totalRefs[index] as DocumentReference,
      {
        storeId: input.storeId,
        productId: item.productId,
        qty: applyDelta(reserved.get(item.productId) ?? 0, qty),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }

  const value = orderValue(accepted);
  return {
    update: {
      items: accepted,
      storeId: input.storeId,
      total: value ?? 0,
      acceptReason: input.reason,
    },
    note: reduced ? input.reason : '',
  };
}

// -------------------------------------------------------------- sendToStore

async function sendToStore(ctx: Ctx): Promise<Change> {
  const { tx, companyRef, order, orderId } = ctx;
  if (!order.storeId) {
    throw new HttpsError('failed-precondition', 'The order has no store.', { code: 'no_store' });
  }
  const storeSnap = await tx.get(companyRef.collection('stores').doc(order.storeId));
  const lines = order.items
    .filter((item) => (item.qtyAccepted ?? 0) > 0)
    .map((item) => ({
      productId: item.productId,
      code: item.code,
      name: item.name,
      packSize: item.packSize,
      baseUnit: item.baseUnit,
      qty: item.qtyAccepted as number,
      qtySet: null,
      location: `store_${order.storeId}`,
      locationName: text(storeSnap.get('name')),
    }));
  tx.set(companyRef.collection('pickLists').doc(orderId), {
    orderId,
    orderNo: order.orderNo,
    distributorId: order.distributorId,
    distributorName: order.distributorName,
    storeId: order.storeId,
    status: 'open',
    lines,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { update: {}, note: '' };
}

// -------------------------------------------------------------- confirmSet

async function confirmSet(ctx: Ctx, input: Input<'confirmSet'>): Promise<Change> {
  const { tx, companyRef, order, orderId } = ctx;
  const storeId = order.storeId;
  if (!storeId) {
    throw new HttpsError('failed-precondition', 'The order has no store.', { code: 'no_store' });
  }
  const entered = new Map<string, number>();
  for (const line of input.lines) {
    if (entered.has(line.productId)) throw invalid('A product can only appear once.');
    entered.set(line.productId, line.qtySet);
  }
  const picked = order.items.filter((item) => (item.qtyAccepted ?? 0) > 0);
  if (entered.size !== picked.length || picked.some((item) => !entered.has(item.productId))) {
    throw invalid('Confirm every line on the pick list.', { code: 'incomplete_set' });
  }
  for (const item of picked) {
    if ((entered.get(item.productId) as number) > (item.qtyAccepted as number)) {
      throw invalid('A line cannot be set for more than was accepted.', {
        code: 'over_accepted',
        productId: item.productId,
      });
    }
  }
  if (![...entered.values()].some((qty) => qty > 0)) {
    throw invalid('Nothing was set. Cancel the order instead.', { code: 'nothing_set' });
  }

  const held = await readReservations(ctx);
  const totals = await readTotals(
    ctx,
    picked.map((item) => ({ storeId, productId: item.productId })),
  );
  const pickRef = companyRef.collection('pickLists').doc(orderId);
  const pickSnap = await tx.get(pickRef);

  const previous = new Map(held.map((item) => [item.productId, heldQty(item)]));
  const plan = planSet(
    picked.map((item) => ({
      productId: item.productId,
      accepted: item.qtyAccepted as number,
      set: entered.get(item.productId) as number,
    })),
    previous,
  );
  for (const line of plan) {
    const id = totalId(storeId, line.productId);
    tx.set(
      companyRef.collection('reservations').doc(reservationId(orderId, line.productId)),
      { qty: line.held, status: line.status, updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
    if (line.delta !== 0) {
      tx.set(
        companyRef.collection('reservedTotals').doc(id),
        {
          storeId,
          productId: line.productId,
          qty: applyDelta(totals.get(id) ?? 0, line.delta),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
    }
  }

  const items = order.items.map((item) => ({
    ...item,
    qtySet: (item.qtyAccepted ?? 0) > 0 ? (entered.get(item.productId) as number) : 0,
  }));
  const differences = items
    .filter(
      (item) =>
        (item.qtyAccepted ?? 0) > 0 && (item.qtySet as number) < (item.qtyAccepted as number),
    )
    .map((item) => ({
      productId: item.productId,
      name: item.name,
      qtyAccepted: item.qtyAccepted as number,
      qtySet: item.qtySet as number,
    }));
  if (pickSnap.exists) {
    tx.update(pickRef, {
      status: 'done',
      lines: (pickSnap.get('lines') as Record<string, unknown>[]).map((line) => ({
        ...line,
        qtySet: entered.get(text(line.productId)) ?? null,
      })),
      completedBy: ctx.caller.uid,
      completedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  const shortUnits = differences.reduce((sum, line) => sum + (line.qtyAccepted - line.qtySet), 0);
  const autoNote =
    differences.length > 0
      ? `${differences.length} ${differences.length === 1 ? 'line' : 'lines'} set short (${shortUnits} units)`
      : '';
  return {
    update: { items, total: orderValue(items) ?? 0, setDifferences: differences },
    note: [autoNote, input.note].filter((part) => part !== '').join('. '),
  };
}

// --------------------------------------------------------------------- bill

async function bill(ctx: Ctx, input: Input<'bill'>): Promise<Change> {
  const { tx, db, companyRef, order, orderId, caller, company } = ctx;
  // Only what the store set goes on the bill; a line set at 0 is left off.
  const lines: BillInputLine[] = order.items
    .filter((item) => (item.qtySet ?? 0) > 0)
    .map((item) => ({
      productId: item.productId,
      code: item.code,
      name: item.name,
      qty: item.qtySet as number,
      unitPrice: item.unitPrice,
      lineDiscount: 0,
      vatApplicable: item.vatApplicable,
    }));
  const issued = await issueBill(
    { tx, db, companyRef, company, caller },
    {
      distributorId: order.distributorId,
      lines,
      order: { id: orderId, no: order.orderNo },
      note: '',
      override: input.creditOverride ?? null,
    },
  );
  return {
    update: { billId: issued.billId, billNo: issued.billNo, billTotal: issued.total },
    note: issued.billNo,
    extra: { billId: issued.billId, billNo: issued.billNo },
  };
}

// ----------------------------------------------------------- reject, cancel

async function release(ctx: Ctx, reason: string): Promise<Change> {
  const { tx, companyRef, orderId } = ctx;
  const pickRef = companyRef.collection('pickLists').doc(orderId);
  const pickSnap = await tx.get(pickRef);
  await endReservations(ctx, 'released');
  if (pickSnap.exists) {
    tx.update(pickRef, { status: 'cancelled', updatedAt: FieldValue.serverTimestamp() });
  }
  return { update: { closeReason: reason }, note: reason };
}

// ------------------------------------------------------------- transactions

async function loadAndCheck(
  tx: Transaction,
  db: Firestore,
  caller: Caller,
  input: AdvanceInput,
): Promise<{ ctx: Ctx; alreadyDone: boolean; to: OrderStatus }> {
  const companyRef = db.doc(`companies/${caller.companyId}`);
  const orderRef = companyRef.collection('orders').doc(input.orderId);
  const [orderSnap, company] = await Promise.all([tx.get(orderRef), tx.get(companyRef)]);
  if (!orderSnap.exists) throw new HttpsError('not-found', 'Order not found.');
  const order = readStoredOrder(orderSnap);
  const check = checkAction({
    action: input.action,
    role: caller.role,
    status: order.status,
    ownDistributor: caller.distributorId !== null && caller.distributorId === order.distributorId,
  });
  if (!check.ok) {
    if (check.code === 'forbidden') {
      throw new HttpsError('permission-denied', 'You cannot do this to this order.', {
        code: 'forbidden',
        status: order.status,
      });
    }
    throw wrongStatus(order.status, input.action);
  }
  return {
    ctx: { tx, db, companyRef, orderRef, orderId: input.orderId, order, company, caller },
    alreadyDone: check.alreadyDone,
    to: check.to,
  };
}

async function runChange(ctx: Ctx, input: AdvanceInput): Promise<Change> {
  switch (input.action) {
    case 'accept':
      return accept(ctx, input);
    case 'sendToStore':
      return sendToStore(ctx);
    case 'confirmSet':
      return confirmSet(ctx, input);
    case 'bill':
      return bill(ctx, input);
    case 'reject':
    case 'cancel':
      return release(ctx, input.reason);
    case 'dispatch':
      throw new Error('dispatch is handled by runDispatch');
  }
}

export async function runAdvanceOrder(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
  deps: SendDeps = {},
): Promise<OrderActionResult> {
  const parsed = advanceSchema.safeParse(data);
  if (!parsed.success) throw invalid('The request is not valid.');
  const input = parsed.data;
  if (input.action === 'dispatch') return runDispatch(caller, input, db, deps);

  const outcome = await db.runTransaction(async (tx) => {
    const { ctx, alreadyDone, to } = await loadAndCheck(tx, db, caller, input);
    if (alreadyDone) {
      return { done: result(input.orderId, ctx.order, to, true), facts: null };
    }
    const change = await runChange(ctx, input);
    const items = (change.update.items as OrderItem[] | undefined) ?? ctx.order.items;
    tx.update(ctx.orderRef, {
      ...change.update,
      status: to,
      statusHistory: historyWith(ctx.order, to, caller.uid, change.note),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return {
      done: result(input.orderId, ctx.order, to, false, change.extra),
      facts: factsOf(input.orderId, ctx.order, items),
    };
  });

  if (outcome.facts) {
    await notifyOrderEvent(db, caller.companyId, outcome.facts, outcome.done.status, {
      byDistributor: caller.role === 'distributor',
    });
  }
  return outcome.done;
}

// ----------------------------------------------------------------- dispatch

type GrnItemDraft = {
  productId: string;
  code: string;
  name: string;
  packSize: number;
  baseUnit: string;
  qtySent: number;
  qtyReceived: null;
  unitPrice: number;
  shortageAction: null;
  reason: string;
};

function grnItemsOf(items: readonly OrderItem[]): GrnItemDraft[] {
  return items
    .filter((item) => (item.qtySet ?? 0) > 0)
    .map((item) => ({
      productId: item.productId,
      code: item.code,
      name: item.name,
      packSize: item.packSize,
      baseUnit: item.baseUnit,
      qtySent: item.qtySet as number,
      qtyReceived: null,
      unitPrice: item.unitPrice,
      shortageAction: null,
      reason: '',
    }));
}

/**
 * billed -> dispatched. Step 1 writes (or refreshes) the draft GRN and links it
 * to the order; step 2 sends it through the GRN functions, which move the goods
 * and queue the SMS; step 3 moves the order and ends its reservations. A retry
 * of any step finds the work already done and carries on.
 */
async function runDispatch(
  caller: Caller,
  input: Input<'dispatch'>,
  db: Firestore,
  deps: SendDeps,
): Promise<OrderActionResult> {
  const { orderId } = input;

  // Step 1: validate, then prepare the draft GRN.
  const prepared = await db.runTransaction(async (tx) => {
    const { ctx, alreadyDone } = await loadAndCheck(tx, db, caller, input);
    const { order, companyRef } = ctx;
    if (alreadyDone) {
      return {
        done: result(orderId, order, order.status, true, order.grnId ? { grnId: order.grnId } : {}),
        grnId: null,
        order,
      };
    }
    if (!order.storeId) {
      throw new HttpsError('failed-precondition', 'The order has no store.', { code: 'no_store' });
    }
    const items = grnItemsOf(order.items);
    if (items.length === 0) {
      throw new HttpsError('failed-precondition', 'There is nothing to dispatch.', {
        code: 'nothing_set',
      });
    }
    const grnRef = order.grnId
      ? companyRef.collection('grns').doc(order.grnId)
      : companyRef.collection('grns').doc();
    const existing = order.grnId ? await tx.get(grnRef) : null;
    const content = {
      distributorId: order.distributorId,
      fromStoreId: order.storeId,
      items,
      notes: `Order ${order.orderNo}`,
      vehicleNo: input.vehicleNo,
      driverName: input.driverName,
      orderId,
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (existing?.exists) {
      if (existing.get('status') === 'draft') tx.update(grnRef, content);
    } else {
      tx.create(grnRef, {
        ...content,
        status: 'draft',
        createdBy: caller.uid,
        createdByName: '',
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    tx.update(ctx.orderRef, {
      grnId: grnRef.id,
      dispatch: {
        vehicleNo: input.vehicleNo,
        driverName: input.driverName,
        driverPhone: input.driverPhone,
        expectedDate: input.expectedDate,
        note: input.note,
      },
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { done: null, grnId: grnRef.id, order };
  });
  if (prepared.done) return prepared.done;
  const grnId = prepared.grnId as string;

  // Step 2: the GRN functions move the goods and queue the SMS.
  const sent = await runSendGrn(caller, { grnId }, db, deps);

  // Step 3: move the order and end its reservations.
  const finished = await db.runTransaction(async (tx) => {
    const { ctx, alreadyDone } = await loadAndCheck(tx, db, caller, input);
    const { order, companyRef } = ctx;
    if (alreadyDone) {
      return {
        done: result(orderId, order, order.status, true, { grnId, grnNo: sent.grnNo }),
        facts: null,
        status: order.status,
      };
    }
    const grnSnap = await tx.get(companyRef.collection('grns').doc(grnId));
    await endReservations(ctx, 'dispatched');
    // The distributor may have received the goods before this step ran.
    const alreadyReceived = grnSnap.get('status') === 'approved';
    const status: OrderStatus = alreadyReceived ? 'grn_approved' : 'dispatched';
    let history = historyWith(order, 'dispatched', caller.uid, sent.grnNo);
    if (alreadyReceived)
      history = [
        ...history,
        { status: 'grn_approved', by: 'system', at: Timestamp.now(), note: sent.grnNo },
      ];
    tx.update(ctx.orderRef, {
      status,
      grnId,
      statusHistory: history,
      dispatchedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return {
      done: result(orderId, order, status, false, { grnId, grnNo: sent.grnNo }),
      facts: factsOf(orderId, order, order.items),
      status,
    };
  });

  if (finished.facts) {
    await notifyOrderEvent(db, caller.companyId, finished.facts, 'dispatched');
    if (finished.status === 'grn_approved') {
      await notifyOrderEvent(db, caller.companyId, finished.facts, 'grn_approved');
    }
  }
  return finished.done;
}

// ------------------------------------------------------- GRN approved (system)

/**
 * dispatched -> grn_approved, set by the system when the order's GRN is
 * approved. Only an order that is dispatched and linked to this GRN moves; any
 * other order (or a repeat) is left alone. Returns whether it moved.
 */
export async function markGrnApproved(
  db: Firestore,
  companyId: string,
  orderId: string,
  grnId: string,
): Promise<boolean> {
  const orderRef = db.doc(`companies/${companyId}/orders/${orderId}`);
  const outcome = await db.runTransaction(async (tx) => {
    const snap = await tx.get(orderRef);
    if (!snap.exists) return null;
    const order = readStoredOrder(snap);
    if (order.status !== 'dispatched' || order.grnId !== grnId) return null;
    tx.update(orderRef, {
      status: 'grn_approved',
      statusHistory: historyWith(order, 'grn_approved', 'system', ''),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return factsOf(orderId, order, order.items);
  });
  if (!outcome) return false;
  await notifyOrderEvent(db, companyId, outcome, 'grn_approved');
  return true;
}
