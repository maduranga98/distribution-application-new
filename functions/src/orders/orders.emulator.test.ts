import { randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { runApproveGrn } from '../grn/handlers';
import { markGrnApproved, runAdvanceOrder, type OrderActionResult } from './advance';
import { ORDER_STATUSES, type OrderStatus } from './model';
import { runPlaceOrder } from './place';
import { ORDER_ACTIONS, type OrderAction } from './transitions';

const db = adminDb();

type World = {
  companyId: string;
  owner: Caller;
  manager: Caller;
  store: Caller;
  d1: Caller;
  d2: Caller;
  rep: Caller;
};

type Options = {
  mode?: 'principal' | 'direct';
  allowNegativeStock?: boolean;
  orderEmailEnabled?: boolean;
  stock?: Record<string, number>;
};

function caller(
  companyId: string,
  role: Caller['role'],
  uid: string,
  distributorId: string | null,
): Caller {
  return { uid, companyId, role, distributorId };
}

/** A company with one store, two distributors (d1 has a price list), two products and stock. */
async function world(options: Options = {}): Promise<World> {
  const companyId = `co-${randomUUID()}`;
  const company = db.doc(`companies/${companyId}`);
  await company.set({
    name: 'Test Co',
    settings: {
      mode: options.mode ?? 'principal',
      allowNegativeStock: options.allowNegativeStock ?? false,
      orderEmailEnabled: options.orderEmailEnabled ?? false,
      orderPrefix: 'ORD',
      billPrefix: 'DB',
      grnPrefix: 'GRN',
      vatRate: 18,
      smsEnabled: false,
    },
  });
  await company.collection('stores').doc('s1').set({ name: 'Main store', active: true });
  await company.collection('distributors').doc('d1').set({
    name: 'Kandy Traders',
    active: true,
    priceListId: 'pl1',
    smsNumber: '',
    phone: '',
  });
  await company
    .collection('distributors')
    .doc('d2')
    .set({ name: 'Galle Traders', active: true, phone: '' });
  await company
    .collection('priceLists')
    .doc('pl1')
    .set({ active: true, effectiveFrom: '2020-01-01' });
  await company.collection('priceLists').doc('pl1').collection('items').doc('i1').set({
    productId: 'p1',
    companyPrice: 8_000,
    active: true,
  });
  for (const [id, price, vat] of [
    ['p1', 10_000, true],
    ['p2', 5_000, false],
  ] as const) {
    await company
      .collection('products')
      .doc(id)
      .set({
        code: id.toUpperCase(),
        name: `Product ${id}`,
        packSize: 12,
        baseUnit: 'pcs',
        companyPrice: price,
        vatApplicable: vat,
        active: true,
      });
  }
  const stock = options.stock ?? { p1: 100, p2: 50 };
  for (const [productId, qty] of Object.entries(stock)) {
    await company.collection('stockBalances').doc(`store_s1_${productId}`).set({
      productId,
      location: 'store_s1',
      locationType: 'store',
      locationId: 's1',
      distributorId: null,
      qty,
    });
  }
  await company
    .collection('users')
    .doc('owner-1')
    .set({ role: 'owner', email: 'owner@example.com', active: true });
  return {
    companyId,
    owner: caller(companyId, 'owner', 'owner-1', null),
    manager: caller(companyId, 'manager', 'manager-1', null),
    store: caller(companyId, 'store', 'store-1', null),
    d1: caller(companyId, 'distributor', 'dist-user-1', 'd1'),
    d2: caller(companyId, 'distributor', 'dist-user-2', 'd2'),
    rep: caller(companyId, 'rep', 'rep-1', 'd1'),
  };
}

const company = (w: World) => db.doc(`companies/${w.companyId}`);

async function place(
  w: World,
  lines: Record<string, number> = { p1: 30, p2: 10 },
  who: Caller = w.d1,
): Promise<string> {
  const result = await runPlaceOrder(
    who,
    {
      clientRef: randomUUID(),
      notes: 'Please deliver Friday',
      ...(who.role === 'owner' || who.role === 'manager' ? { distributorId: 'd1' } : {}),
      lines: Object.entries(lines).map(([productId, qty]) => ({ productId, qty })),
    },
    db,
  );
  return result.orderId;
}

const advance = (who: Caller, payload: Record<string, unknown>) =>
  runAdvanceOrder(who, payload, db);

const accept = (w: World, orderId: string, extra: Record<string, unknown> = {}) =>
  advance(w.owner, { action: 'accept', orderId, storeId: 's1', ...extra });

async function reserved(w: World, productId = 'p1'): Promise<number> {
  const snap = await company(w).collection('reservedTotals').doc(`s1_${productId}`).get();
  return snap.exists ? (snap.get('qty') as number) : 0;
}

async function reservation(w: World, orderId: string, productId = 'p1') {
  const snap = await company(w).collection('reservations').doc(`${orderId}_${productId}`).get();
  return snap.exists
    ? { qty: snap.get('qty') as number, status: snap.get('status') as string }
    : null;
}

async function orderDoc(w: World, orderId: string) {
  return (await company(w).collection('orders').doc(orderId).get()).data() as Record<
    string,
    unknown
  >;
}

async function statusOf(w: World, orderId: string): Promise<string> {
  return (await orderDoc(w, orderId)).status as string;
}

async function historyOf(w: World, orderId: string): Promise<string[]> {
  const history = (await orderDoc(w, orderId)).statusHistory as { status: string }[];
  return history.map((entry) => entry.status);
}

async function onHand(w: World, productId = 'p1'): Promise<number> {
  const snap = await company(w).collection('stockBalances').doc(`store_s1_${productId}`).get();
  return snap.get('qty') as number;
}

async function failure(promise: Promise<unknown>): Promise<HttpsError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpsError) return error;
    throw error;
  }
  throw new Error('Expected the call to fail');
}

const detail = (error: HttpsError): Record<string, unknown> =>
  (error.details ?? {}) as Record<string, unknown>;

/** Walks an order to `target` through the real functions. */
async function orderAt(
  w: World,
  target: OrderStatus,
  lines?: Record<string, number>,
): Promise<string> {
  const id = await place(w, lines);
  if (target === 'placed') return id;
  if (target === 'rejected') {
    await advance(w.owner, { action: 'reject', orderId: id, reason: 'No capacity' });
    return id;
  }
  if (target === 'cancelled') {
    await advance(w.owner, { action: 'cancel', orderId: id, reason: 'Duplicate' });
    return id;
  }
  await accept(w, id);
  if (target === 'accepted') return id;
  await advance(w.owner, { action: 'sendToStore', orderId: id });
  if (target === 'sent_to_store') return id;
  const order = await orderDoc(w, id);
  const items = order.items as { productId: string; qtyAccepted: number }[];
  await advance(w.store, {
    action: 'confirmSet',
    orderId: id,
    lines: items.map((item) => ({ productId: item.productId, qtySet: item.qtyAccepted })),
  });
  if (target === 'set') return id;
  await advance(w.owner, { action: 'bill', orderId: id });
  if (target === 'billed') return id;
  await advance(w.store, {
    action: 'dispatch',
    orderId: id,
    vehicleNo: 'WP CAB-1234',
    driverName: 'Nimal',
  });
  if (target === 'dispatched') return id;
  const grnId = (await orderDoc(w, id)).grnId as string;
  await runApproveGrn(
    w.d1,
    {
      grnId,
      lines: items.map((item) => ({ productId: item.productId, qtyReceived: item.qtyAccepted })),
    },
    db,
  );
  await markGrnApproved(db, w.companyId, id, grnId);
  return id;
}

// ------------------------------------------------------------------ placing

describe('placeOrder', () => {
  it('numbers the order from the counter and prices it from the distributor price list', async () => {
    const w = await world();
    const first = await runPlaceOrder(
      w.d1,
      { clientRef: randomUUID(), lines: [{ productId: 'p1', qty: 24 }] },
      db,
    );
    const second = await runPlaceOrder(
      w.d1,
      { clientRef: randomUUID(), lines: [{ productId: 'p2', qty: 6 }] },
      db,
    );
    expect(first).toMatchObject({ orderNo: 'ORD-000001', status: 'placed', alreadyDone: false });
    expect(second.orderNo).toBe('ORD-000002');

    const order = await orderDoc(w, first.orderId);
    const items = order.items as { unitPrice: number; qtyOrdered: number; qtyAccepted: null }[];
    expect(items[0]).toMatchObject({ unitPrice: 8_000, qtyOrdered: 24, qtyAccepted: null });
    expect(order).toMatchObject({
      distributorId: 'd1',
      createdBy: 'dist-user-1',
      total: 192_000,
      storeId: null,
    });
    expect(await historyOf(w, first.orderId)).toEqual(['placed']);
  });

  it('uses the product price when the distributor has no price list', async () => {
    const w = await world();
    const id = await runPlaceOrder(
      w.d2,
      { clientRef: randomUUID(), lines: [{ productId: 'p1', qty: 1 }] },
      db,
    );
    const order = await orderDoc(w, id.orderId);
    expect((order.items as { unitPrice: number }[])[0]?.unitPrice).toBe(10_000);
  });

  it('ignores a price sent by the client', async () => {
    const w = await world();
    const result = await runPlaceOrder(
      w.d1,
      { clientRef: randomUUID(), lines: [{ productId: 'p1', qty: 1, unitPrice: 1 }] },
      db,
    );
    const order = await orderDoc(w, result.orderId);
    expect((order.items as { unitPrice: number }[])[0]?.unitPrice).toBe(8_000);
  });

  it('places one order when the same submit is retried', async () => {
    const w = await world();
    const clientRef = randomUUID();
    const body = { clientRef, lines: [{ productId: 'p1', qty: 5 }] };
    const first = await runPlaceOrder(w.d1, body, db);
    const again = await runPlaceOrder(w.d1, body, db);
    expect(again).toMatchObject({ orderId: first.orderId, alreadyDone: true });
    expect((await company(w).collection('orders').get()).size).toBe(1);
  });

  it('takes the distributor from claims, never from the request', async () => {
    const w = await world();
    const error = await failure(
      runPlaceOrder(
        w.d1,
        { clientRef: randomUUID(), distributorId: 'd2', lines: [{ productId: 'p1', qty: 1 }] },
        db,
      ),
    );
    expect(error.code).toBe('permission-denied');
    const own = await runPlaceOrder(
      w.rep,
      { clientRef: randomUUID(), lines: [{ productId: 'p1', qty: 1 }] },
      db,
    );
    expect((await orderDoc(w, own.orderId)).distributorId).toBe('d1');
  });

  it('lets staff place an order for a distributor, and requires them to name it', async () => {
    const w = await world();
    const id = await place(w, { p1: 2 }, w.manager);
    expect((await orderDoc(w, id)).distributorId).toBe('d1');
    const error = await failure(
      runPlaceOrder(w.owner, { clientRef: randomUUID(), lines: [{ productId: 'p1', qty: 1 }] }, db),
    );
    expect(error.code).toBe('invalid-argument');
  });

  it('refuses the store role and a distributor-less account', async () => {
    const w = await world();
    const body = { clientRef: randomUUID(), lines: [{ productId: 'p1', qty: 1 }] };
    expect((await failure(runPlaceOrder(w.store, body, db))).code).toBe('permission-denied');
    const lost = caller(w.companyId, 'distributor', 'x', null);
    expect((await failure(runPlaceOrder(lost, body, db))).code).toBe('permission-denied');
  });

  it('refuses bad lines, inactive products and inactive distributors', async () => {
    const w = await world();
    const base = { clientRef: randomUUID() };
    expect((await failure(runPlaceOrder(w.d1, { ...base, lines: [] }, db))).code).toBe(
      'invalid-argument',
    );
    expect(
      (await failure(runPlaceOrder(w.d1, { ...base, lines: [{ productId: 'p1', qty: 1.5 }] }, db)))
        .code,
    ).toBe('invalid-argument');
    expect(
      (
        await failure(
          runPlaceOrder(
            w.d1,
            {
              ...base,
              lines: [
                { productId: 'p1', qty: 1 },
                { productId: 'p1', qty: 2 },
              ],
            },
            db,
          ),
        )
      ).code,
    ).toBe('invalid-argument');
    expect(
      (await failure(runPlaceOrder(w.d1, { ...base, lines: [{ productId: 'nope', qty: 1 }] }, db)))
        .code,
    ).toBe('failed-precondition');
    await company(w).collection('products').doc('p2').update({ active: false });
    expect(
      (await failure(runPlaceOrder(w.d1, { ...base, lines: [{ productId: 'p2', qty: 1 }] }, db)))
        .code,
    ).toBe('failed-precondition');
    await company(w).collection('distributors').doc('d1').update({ active: false });
    expect(
      (await failure(runPlaceOrder(w.d1, { ...base, lines: [{ productId: 'p1', qty: 1 }] }, db)))
        .code,
    ).toBe('failed-precondition');
  });

  it('is not available in direct mode', async () => {
    const w = await world({ mode: 'direct' });
    const error = await failure(
      runPlaceOrder(
        w.owner,
        { clientRef: randomUUID(), distributorId: 'self', lines: [{ productId: 'p1', qty: 1 }] },
        db,
      ),
    );
    expect(detail(error).code).toBe('direct_mode');
  });

  it('tells the company, and emails the owner only when switched on', async () => {
    const quiet = await world();
    const quietId = await place(quiet);
    const notes = await company(quiet).collection('notifications').get();
    expect(notes.docs.map((doc) => doc.data())).toEqual([
      expect.objectContaining({
        audience: 'company',
        status: 'placed',
        orderId: quietId,
        distributorName: 'Kandy Traders',
      }),
    ]);
    expect((await db.doc(`mail/order_${quiet.companyId}_${quietId}`).get()).exists).toBe(false);

    const loud = await world({ orderEmailEnabled: true });
    const loudId = await place(loud);
    const mail = await db.doc(`mail/order_${loud.companyId}_${loudId}`).get();
    expect(mail.get('to')).toEqual(['owner@example.com']);
    expect(mail.get('message.subject')).toContain('ORD-000001');
  });
});

// --------------------------------------------------------------- happy path

describe('the whole workflow', () => {
  it('takes an order from placed to grn_approved, one step at a time', async () => {
    const w = await world();
    const id = await place(w, { p1: 30, p2: 10 });

    const accepted = await accept(w, id);
    expect(accepted).toMatchObject({ status: 'accepted', alreadyDone: false });
    expect(await reserved(w, 'p1')).toBe(30);
    expect(await reserved(w, 'p2')).toBe(10);

    await advance(w.manager, { action: 'sendToStore', orderId: id });
    const pick = (await company(w).collection('pickLists').doc(id).get()).data();
    expect(pick).toMatchObject({ status: 'open', orderNo: 'ORD-000001', storeId: 's1' });
    expect((pick?.lines as unknown[]).length).toBe(2);

    await advance(w.store, {
      action: 'confirmSet',
      orderId: id,
      lines: [
        { productId: 'p1', qtySet: 30 },
        { productId: 'p2', qtySet: 10 },
      ],
    });
    expect((await company(w).collection('pickLists').doc(id).get()).get('status')).toBe('done');
    expect(await reservation(w, id, 'p1')).toEqual({ qty: 30, status: 'picked' });
    expect(await reserved(w, 'p1')).toBe(30);

    const billed = await advance(w.owner, { action: 'bill', orderId: id });
    const bill = (
      await company(w)
        .collection('invoices')
        .doc(billed.billId as string)
        .get()
    ).data();
    // p1: 30 x 80.00 = 2,400.00 (VAT applies); p2: 10 x 50.00 = 500.00 (no VAT)
    expect(billed.billId).toBe('DB-000001');
    expect(bill).toMatchObject({
      type: 'distributor_sale',
      billNo: 'DB-000001',
      orderId: id,
      distributorId: 'd1',
      status: 'issued',
      totals: {
        subtotal: 290_000,
        tradeDiscount: 0,
        vatableAmount: 240_000,
        vat: 43_200,
        total: 333_200,
      },
    });

    const dispatched = await advance(w.store, {
      action: 'dispatch',
      orderId: id,
      vehicleNo: 'WP CAB-1234',
      driverName: 'Nimal',
    });
    expect(dispatched).toMatchObject({ status: 'dispatched', grnNo: 'GRN-000001' });
    const grnId = dispatched.grnId as string;
    const grn = (await company(w).collection('grns').doc(grnId).get()).data();
    expect(grn).toMatchObject({
      status: 'sent',
      orderId: id,
      distributorId: 'd1',
      vehicleNo: 'WP CAB-1234',
      driverName: 'Nimal',
    });
    expect(await onHand(w, 'p1')).toBe(70);
    expect(await reserved(w, 'p1')).toBe(0);
    expect(await reservation(w, id, 'p1')).toEqual({ qty: 0, status: 'dispatched' });
    expect((await orderDoc(w, id)).billId).toBe(billed.billId);
    expect((await orderDoc(w, id)).grnId).toBe(grnId);

    await runApproveGrn(
      w.d1,
      {
        grnId,
        lines: [
          { productId: 'p1', qtyReceived: 30 },
          { productId: 'p2', qtyReceived: 10 },
        ],
      },
      db,
    );
    expect(await markGrnApproved(db, w.companyId, id, grnId)).toBe(true);
    expect(await statusOf(w, id)).toBe('grn_approved');
    expect(await historyOf(w, id)).toEqual([
      'placed',
      'accepted',
      'sent_to_store',
      'set',
      'billed',
      'dispatched',
      'grn_approved',
    ]);
    const history = (await orderDoc(w, id)).statusHistory as { by: string }[];
    expect(history[6]?.by).toBe('system');
    expect(await markGrnApproved(db, w.companyId, id, grnId)).toBe(false);
  });

  it('notifies the right audience at each step', async () => {
    const w = await world();
    const id = await orderAt(w, 'dispatched');
    const notes = await company(w).collection('notifications').get();
    const seen = notes.docs.map((doc) => `${doc.get('status')}:${doc.get('audience')}`).sort();
    expect(seen).toEqual(
      [
        'accepted:distributor',
        'billed:distributor',
        'dispatched:distributor',
        'placed:company',
        'sent_to_store:store',
        'set:company',
      ].sort(),
    );
    expect(notes.docs.every((doc) => doc.get('orderId') === id)).toBe(true);
  });

  it('is safe to repeat: a second call changes nothing', async () => {
    const w = await world();
    const id = await place(w);
    await accept(w, id);
    const again = await accept(w, id);
    expect(again).toMatchObject({ status: 'accepted', alreadyDone: true });
    expect(await historyOf(w, id)).toEqual(['placed', 'accepted']);
    expect(await reserved(w, 'p1')).toBe(30);
  });

  it('keeps the order in the order of the history, with who and when', async () => {
    const w = await world();
    const id = await place(w);
    await accept(w, id);
    const history = (await orderDoc(w, id)).statusHistory as {
      status: string;
      by: string;
      at: unknown;
      note: string;
    }[];
    expect(history.map((entry) => entry.by)).toEqual(['dist-user-1', 'owner-1']);
    expect(history.every((entry) => entry.at !== undefined)).toBe(true);
  });
});

// ----------------------------------------------------- allowed transitions

describe('allowed transitions', () => {
  const steps: { action: OrderAction; from: OrderStatus; to: OrderStatus; who: keyof World }[] = [
    { action: 'accept', from: 'placed', to: 'accepted', who: 'owner' },
    { action: 'accept', from: 'placed', to: 'accepted', who: 'manager' },
    { action: 'sendToStore', from: 'accepted', to: 'sent_to_store', who: 'owner' },
    { action: 'sendToStore', from: 'accepted', to: 'sent_to_store', who: 'manager' },
    { action: 'confirmSet', from: 'sent_to_store', to: 'set', who: 'store' },
    { action: 'bill', from: 'set', to: 'billed', who: 'owner' },
    { action: 'bill', from: 'set', to: 'billed', who: 'manager' },
    { action: 'dispatch', from: 'billed', to: 'dispatched', who: 'owner' },
    { action: 'dispatch', from: 'billed', to: 'dispatched', who: 'manager' },
    { action: 'dispatch', from: 'billed', to: 'dispatched', who: 'store' },
    { action: 'reject', from: 'placed', to: 'rejected', who: 'owner' },
    { action: 'reject', from: 'accepted', to: 'rejected', who: 'manager' },
    { action: 'reject', from: 'sent_to_store', to: 'rejected', who: 'owner' },
    { action: 'cancel', from: 'placed', to: 'cancelled', who: 'owner' },
    { action: 'cancel', from: 'accepted', to: 'cancelled', who: 'manager' },
    { action: 'cancel', from: 'sent_to_store', to: 'cancelled', who: 'owner' },
    { action: 'cancel', from: 'placed', to: 'cancelled', who: 'd1' },
  ];

  for (const step of steps) {
    it(`${step.who} can ${step.action} an order that is ${step.from}`, async () => {
      const w = await world();
      const id = await orderAt(w, step.from);
      const payload: Record<string, unknown> = { action: step.action, orderId: id };
      if (step.action === 'accept') payload.storeId = 's1';
      if (step.action === 'reject' || step.action === 'cancel') payload.reason = 'Because';
      if (step.action === 'dispatch')
        Object.assign(payload, { vehicleNo: 'WP CAB-1', driverName: 'Sunil' });
      if (step.action === 'confirmSet') {
        const items = (await orderDoc(w, id)).items as { productId: string; qtyAccepted: number }[];
        payload.lines = items.map((item) => ({
          productId: item.productId,
          qtySet: item.qtyAccepted,
        }));
      }
      const result = await advance(w[step.who], payload);
      expect(result.status).toBe(step.to);
      expect(await statusOf(w, id)).toBe(step.to);
    });
  }
});

// --------------------------------------------------- forbidden transitions

function payloadFor(action: OrderAction, orderId: string): Record<string, unknown> {
  switch (action) {
    case 'accept':
      return { action, orderId, storeId: 's1' };
    case 'sendToStore':
    case 'bill':
      return { action, orderId };
    case 'confirmSet':
      return {
        action,
        orderId,
        lines: [
          { productId: 'p1', qtySet: 1 },
          { productId: 'p2', qtySet: 1 },
        ],
      };
    case 'dispatch':
      return { action, orderId, vehicleNo: 'WP CAB-1', driverName: 'Sunil' };
    case 'reject':
    case 'cancel':
      return { action, orderId, reason: 'Because' };
  }
}

const FROM: Record<OrderAction, OrderStatus[]> = {
  accept: ['placed'],
  sendToStore: ['accepted'],
  confirmSet: ['sent_to_store'],
  bill: ['set'],
  dispatch: ['billed'],
  reject: ['placed', 'accepted', 'sent_to_store'],
  cancel: ['placed', 'accepted', 'sent_to_store'],
};
const TO: Record<OrderAction, OrderStatus> = {
  accept: 'accepted',
  sendToStore: 'sent_to_store',
  confirmSet: 'set',
  bill: 'billed',
  dispatch: 'dispatched',
  reject: 'rejected',
  cancel: 'cancelled',
};

describe('forbidden transitions', () => {
  it('refuses every action from every status it does not start from', async () => {
    // Enough stock for one order in every status at once.
    const w = await world({ stock: { p1: 1_000, p2: 1_000 } });
    const ids = new Map<OrderStatus, string>();
    for (const status of ORDER_STATUSES) ids.set(status, await orderAt(w, status));

    for (const action of ORDER_ACTIONS) {
      for (const status of ORDER_STATUSES) {
        if (FROM[action].includes(status) || status === TO[action]) continue;
        if (action === 'dispatch' && status === 'grn_approved') continue;
        const id = ids.get(status) as string;
        const before = await orderDoc(w, id);
        // A role that may take the action, so only the status is at fault.
        const who = w.owner;
        const error = await failure(advance(who, payloadFor(action, id)));
        expect(error.code, `${action} from ${status}`).toBe('failed-precondition');
        expect(detail(error).code).toBe('wrong_status');
        // A refused action changes nothing.
        expect((await orderDoc(w, id)).statusHistory).toEqual(before.statusHistory);
      }
    }
  });

  it('refuses a role that may not take the action, whatever the status', async () => {
    const w = await world();
    const id = await place(w);
    const rows: [keyof World, OrderAction][] = [
      ['store', 'accept'],
      ['store', 'sendToStore'],
      ['store', 'bill'],
      ['store', 'reject'],
      ['store', 'cancel'],
      ['d1', 'accept'],
      ['d1', 'sendToStore'],
      ['d1', 'confirmSet'],
      ['d1', 'bill'],
      ['d1', 'dispatch'],
      ['d1', 'reject'],
      ['rep', 'accept'],
      ['rep', 'cancel'],
    ];
    for (const [who, action] of rows) {
      const error = await failure(advance(w[who], payloadFor(action, id)));
      expect(error.code, `${who} ${action}`).toBe('permission-denied');
    }
    expect(await statusOf(w, id)).toBe('placed');
  });

  it('lets the owner confirm the pick in a company with no store user', async () => {
    const w = await world();
    const id = await orderAt(w, 'sent_to_store');
    await advance(w.owner, payloadFor('confirmSet', id));
    expect(await statusOf(w, id)).toBe('set');
  });

  it('keeps a distributor to its own order', async () => {
    const w = await world();
    const id = await place(w);
    const error = await failure(
      advance(w.d2, { action: 'cancel', orderId: id, reason: 'Not mine' }),
    );
    expect(error.code).toBe('permission-denied');
    expect(await statusOf(w, id)).toBe('placed');
  });

  it('stops a distributor withdrawing once the company has accepted', async () => {
    const w = await world();
    const id = await orderAt(w, 'accepted');
    const error = await failure(
      advance(w.d1, { action: 'cancel', orderId: id, reason: 'Changed my mind' }),
    );
    expect(error.code).toBe('permission-denied');
    expect(await reserved(w)).toBe(30);
  });

  it('never cancels or rejects from set onward', async () => {
    const w = await world();
    const id = await orderAt(w, 'set');
    for (const action of ['cancel', 'reject'] as const) {
      const error = await failure(advance(w.owner, { action, orderId: id, reason: 'Too late' }));
      expect(detail(error).code).toBe('wrong_status');
    }
  });

  it('refuses a missing order, an unknown action and a missing reason', async () => {
    const w = await world();
    const id = await place(w);
    expect((await failure(advance(w.owner, payloadFor('accept', 'nope')))).code).toBe('not-found');
    expect((await failure(advance(w.owner, { action: 'teleport', orderId: id }))).code).toBe(
      'invalid-argument',
    );
    expect((await failure(advance(w.owner, { action: 'cancel', orderId: id }))).code).toBe(
      'invalid-argument',
    );
    expect(
      (await failure(advance(w.owner, { action: 'reject', orderId: id, reason: '   ' }))).code,
    ).toBe('invalid-argument');
  });

  it('does not let another company touch the order', async () => {
    const w = await world();
    const other = await world();
    const id = await place(w);
    const error = await failure(advance(other.owner, payloadFor('accept', id)));
    expect(error.code).toBe('not-found');
    expect(await statusOf(w, id)).toBe('placed');
  });
});

// ------------------------------------------------------------------- accept

describe('accepting an order', () => {
  it('reserves stock, so available drops while on hand does not', async () => {
    const w = await world();
    const id = await place(w, { p1: 30 });
    await accept(w, id);
    expect(await onHand(w)).toBe(100);
    expect(await reserved(w)).toBe(30);
    expect(await reservation(w, id)).toEqual({ qty: 30, status: 'reserved' });
  });

  it('adds up reservations across orders and refuses what is no longer available', async () => {
    const w = await world();
    const a = await place(w, { p1: 70 });
    const b = await place(w, { p1: 40 });
    await accept(w, a);
    expect(await reserved(w)).toBe(70);

    const error = await failure(accept(w, b));
    expect(detail(error).code).toBe('insufficient_stock');
    expect(detail(error).shortages).toEqual([
      { productId: 'p1', name: 'Product p1', available: 30, requested: 40 },
    ]);
    expect(await statusOf(w, b)).toBe('placed');
    expect(await reserved(w)).toBe(70);

    await accept(w, b, { lines: [{ productId: 'p1', qtyAccepted: 30 }], reason: 'Only 30 left' });
    expect(await reserved(w)).toBe(100);
  });

  it('lets the company reduce quantities, with a reason', async () => {
    const w = await world();
    const id = await place(w, { p1: 30, p2: 10 });
    const missing = await failure(accept(w, id, { lines: [{ productId: 'p1', qtyAccepted: 20 }] }));
    expect(detail(missing).code).toBe('reason_required');

    await accept(w, id, { lines: [{ productId: 'p1', qtyAccepted: 20 }], reason: 'Short supply' });
    const order = await orderDoc(w, id);
    const items = order.items as { productId: string; qtyOrdered: number; qtyAccepted: number }[];
    expect(items.map((item) => [item.qtyOrdered, item.qtyAccepted])).toEqual([
      [30, 20],
      [10, 10],
    ]);
    expect(order.total).toBe(20 * 8_000 + 10 * 5_000);
    expect(await reserved(w, 'p1')).toBe(20);
    const history = order.statusHistory as { note: string }[];
    expect(history[1]?.note).toBe('Short supply');
  });

  it('can drop a line by accepting none of it, but not the whole order', async () => {
    const w = await world();
    const id = await place(w, { p1: 30, p2: 10 });
    await accept(w, id, { lines: [{ productId: 'p2', qtyAccepted: 0 }], reason: 'Out of stock' });
    expect(await reservation(w, id, 'p2')).toBeNull();

    const other = await place(w, { p1: 5 });
    const error = await failure(
      accept(w, other, { lines: [{ productId: 'p1', qtyAccepted: 0 }], reason: 'x' }),
    );
    expect(detail(error).code).toBe('nothing_accepted');
  });

  it('refuses to accept more than was ordered, an unknown line, or a bad store', async () => {
    const w = await world();
    const id = await place(w, { p1: 10 });
    const over = await failure(
      accept(w, id, { lines: [{ productId: 'p1', qtyAccepted: 11 }], reason: 'x' }),
    );
    expect(detail(over).code).toBe('over_ordered');
    const unknown = await failure(
      accept(w, id, { lines: [{ productId: 'zzz', qtyAccepted: 1 }], reason: 'x' }),
    );
    expect(unknown.code).toBe('invalid-argument');
    const store = await failure(
      advance(w.owner, { action: 'accept', orderId: id, storeId: 'nope' }),
    );
    expect(detail(store).code).toBe('inactive_store');
    expect(await statusOf(w, id)).toBe('placed');
  });

  it('may over-reserve when the company allows negative stock', async () => {
    const w = await world({ allowNegativeStock: true, stock: { p1: 5, p2: 5 } });
    const id = await place(w, { p1: 30 });
    await accept(w, id);
    expect(await reserved(w)).toBe(30);
  });
});

// ------------------------------------------------------------- set the goods

describe('confirming the set', () => {
  it('records differences and returns the shortfall to available stock', async () => {
    const w = await world();
    const id = await orderAt(w, 'sent_to_store', { p1: 30, p2: 10 });
    expect(await reserved(w, 'p1')).toBe(30);

    await advance(w.store, {
      action: 'confirmSet',
      orderId: id,
      lines: [
        { productId: 'p1', qtySet: 25 },
        { productId: 'p2', qtySet: 10 },
      ],
    });
    const order = await orderDoc(w, id);
    const items = order.items as { productId: string; qtyAccepted: number; qtySet: number }[];
    expect(items.map((item) => item.qtySet)).toEqual([25, 10]);
    expect(order.setDifferences).toEqual([
      { productId: 'p1', name: 'Product p1', qtyAccepted: 30, qtySet: 25 },
    ]);
    expect(order.total).toBe(25 * 8_000 + 10 * 5_000);
    const history = order.statusHistory as { note: string }[];
    expect(history[3]?.note).toContain('1 line set short (5 units)');
    expect(await reserved(w, 'p1')).toBe(25);
    expect(await reservation(w, id, 'p1')).toEqual({ qty: 25, status: 'picked' });
    expect(await onHand(w, 'p1')).toBe(100);
  });

  it('releases a line set at zero and bills only what was set', async () => {
    const w = await world();
    const id = await orderAt(w, 'sent_to_store', { p1: 30, p2: 10 });
    await advance(w.store, {
      action: 'confirmSet',
      orderId: id,
      lines: [
        { productId: 'p1', qtySet: 0 },
        { productId: 'p2', qtySet: 10 },
      ],
    });
    expect(await reservation(w, id, 'p1')).toEqual({ qty: 0, status: 'released' });
    expect(await reserved(w, 'p1')).toBe(0);
    const billed = await advance(w.owner, { action: 'bill', orderId: id });
    const bill = (
      await company(w)
        .collection('invoices')
        .doc(billed.billId as string)
        .get()
    ).data();
    expect((bill?.items as unknown[]).length).toBe(1);
    expect(bill?.totals).toMatchObject({ subtotal: 50_000, vat: 0, total: 50_000 });
  });

  it('rejects an incomplete, excessive or empty set', async () => {
    const w = await world();
    const id = await orderAt(w, 'sent_to_store', { p1: 30, p2: 10 });
    const set = (lines: { productId: string; qtySet: number }[]) =>
      advance(w.store, { action: 'confirmSet', orderId: id, lines });

    expect(detail(await failure(set([{ productId: 'p1', qtySet: 30 }]))).code).toBe(
      'incomplete_set',
    );
    expect(
      detail(
        await failure(
          set([
            { productId: 'p1', qtySet: 31 },
            { productId: 'p2', qtySet: 1 },
          ]),
        ),
      ).code,
    ).toBe('over_accepted');
    expect(
      detail(
        await failure(
          set([
            { productId: 'p1', qtySet: 0 },
            { productId: 'p2', qtySet: 0 },
          ]),
        ),
      ).code,
    ).toBe('nothing_set');
    expect(await statusOf(w, id)).toBe('sent_to_store');
    expect(await reserved(w, 'p1')).toBe(30);
  });

  it('keeps the set goods reserved until they leave the store', async () => {
    const w = await world();
    await orderAt(w, 'set', { p1: 60 });
    // 100 on hand, 60 set aside: another order may only reserve the remaining 40.
    const next = await place(w, { p1: 50 });
    const error = await failure(accept(w, next));
    expect(detail(error).shortages).toEqual([
      { productId: 'p1', name: 'Product p1', available: 40, requested: 50 },
    ]);
  });
});

// ------------------------------------------------------------ cancel release

describe('cancelling and rejecting release stock', () => {
  for (const from of ['accepted', 'sent_to_store'] as const) {
    for (const action of ['cancel', 'reject'] as const) {
      it(`${action} while ${from} frees the reserved stock`, async () => {
        const w = await world();
        const id = await orderAt(w, from, { p1: 30, p2: 10 });
        expect(await reserved(w, 'p1')).toBe(30);
        expect(await reserved(w, 'p2')).toBe(10);

        const result = await advance(w.owner, { action, orderId: id, reason: 'Customer closed' });
        expect(result.status).toBe(action === 'cancel' ? 'cancelled' : 'rejected');
        expect(await reserved(w, 'p1')).toBe(0);
        expect(await reserved(w, 'p2')).toBe(0);
        expect(await reservation(w, id, 'p1')).toEqual({ qty: 0, status: 'released' });
        expect(await onHand(w, 'p1')).toBe(100);
        const history = (await orderDoc(w, id)).statusHistory as { note: string }[];
        expect(history.at(-1)?.note).toBe('Customer closed');
        if (from === 'sent_to_store') {
          expect((await company(w).collection('pickLists').doc(id).get()).get('status')).toBe(
            'cancelled',
          );
        }
      });
    }
  }

  it('lets the next order reserve what a cancelled order held', async () => {
    const w = await world();
    const a = await place(w, { p1: 100 });
    await accept(w, a);
    const b = await place(w, { p1: 100 });
    expect(detail(await failure(accept(w, b))).code).toBe('insufficient_stock');
    await advance(w.owner, { action: 'cancel', orderId: a, reason: 'Duplicate' });
    await accept(w, b);
    expect(await reserved(w)).toBe(100);
  });

  it('releases only its own share when two orders hold the same product', async () => {
    const w = await world();
    const a = await place(w, { p1: 20 });
    const b = await place(w, { p1: 35 });
    await accept(w, a);
    await accept(w, b);
    expect(await reserved(w)).toBe(55);
    await advance(w.owner, { action: 'cancel', orderId: a, reason: 'x' });
    expect(await reserved(w)).toBe(35);
    expect(await reservation(w, b)).toEqual({ qty: 35, status: 'reserved' });
  });

  it('cancelling a placed order touches no stock', async () => {
    const w = await world();
    const id = await place(w);
    await advance(w.d1, { action: 'cancel', orderId: id, reason: 'Ordered twice' });
    expect(await reserved(w)).toBe(0);
    expect(await statusOf(w, id)).toBe('cancelled');
  });

  it('is safe to repeat', async () => {
    const w = await world();
    const id = await orderAt(w, 'accepted', { p1: 30 });
    await advance(w.owner, { action: 'cancel', orderId: id, reason: 'x' });
    const again = await advance(w.owner, { action: 'cancel', orderId: id, reason: 'x' });
    expect(again.alreadyDone).toBe(true);
    expect(await reserved(w)).toBe(0);
  });

  it('tells the other side that the order was withdrawn', async () => {
    const w = await world();
    const byDistributor = await place(w);
    await advance(w.d1, { action: 'cancel', orderId: byDistributor, reason: 'x' });
    const byCompany = await place(w);
    await advance(w.owner, { action: 'cancel', orderId: byCompany, reason: 'y' });
    const notes = await company(w).collection('notifications').get();
    const cancelled = notes.docs
      .filter((doc) => doc.get('status') === 'cancelled')
      .map(
        (doc) =>
          `${doc.get('orderId') === byDistributor ? 'distributor-cancelled' : 'company-cancelled'}:${doc.get('audience')}`,
      )
      .sort();
    expect(cancelled).toEqual(['company-cancelled:distributor', 'distributor-cancelled:company']);
  });
});

// ----------------------------------------------------------------- dispatch

describe('dispatching', () => {
  it('requires a vehicle and a driver', async () => {
    const w = await world();
    const id = await orderAt(w, 'billed');
    const error = await failure(
      advance(w.owner, { action: 'dispatch', orderId: id, vehicleNo: '', driverName: 'Nimal' }),
    );
    expect(error.code).toBe('invalid-argument');
    expect(await statusOf(w, id)).toBe('billed');
  });

  it('can be finished by repeating it after the stock was short', async () => {
    const w = await world();
    const id = await orderAt(w, 'billed', { p1: 30 });
    await company(w).collection('stockBalances').doc('store_s1_p1').update({ qty: 10 });

    const error = await failure(
      advance(w.owner, {
        action: 'dispatch',
        orderId: id,
        vehicleNo: 'WP CAB-1',
        driverName: 'Nimal',
      }),
    );
    expect(detail(error).code).toBe('insufficient_stock');
    expect(await statusOf(w, id)).toBe('billed');
    const grnId = (await orderDoc(w, id)).grnId as string;
    expect((await company(w).collection('grns').doc(grnId).get()).get('status')).toBe('draft');
    expect(await reserved(w)).toBe(30);

    await company(w).collection('stockBalances').doc('store_s1_p1').update({ qty: 100 });
    const done = await advance(w.owner, {
      action: 'dispatch',
      orderId: id,
      vehicleNo: 'WP CAB-2',
      driverName: 'Kamal',
    });
    expect(done).toMatchObject({ status: 'dispatched', grnId });
    expect((await company(w).collection('grns').get()).size).toBe(1);
    expect((await company(w).collection('grns').doc(grnId).get()).data()).toMatchObject({
      status: 'sent',
      vehicleNo: 'WP CAB-2',
      driverName: 'Kamal',
    });
    expect(await reserved(w)).toBe(0);
    expect(await onHand(w)).toBe(70);
  });

  it('does not send the goods twice when repeated', async () => {
    const w = await world();
    const id = await orderAt(w, 'dispatched', { p1: 30 });
    const again = await advance(w.owner, {
      action: 'dispatch',
      orderId: id,
      vehicleNo: 'WP CAB-1',
      driverName: 'Nimal',
    });
    expect(again.alreadyDone).toBe(true);
    expect(await onHand(w)).toBe(70);
    expect(await historyOf(w, id)).toEqual([
      'placed',
      'accepted',
      'sent_to_store',
      'set',
      'billed',
      'dispatched',
    ]);
  });

  it('sends only what the store set', async () => {
    const w = await world();
    const id = await place(w, { p1: 30, p2: 10 });
    await accept(w, id);
    await advance(w.owner, { action: 'sendToStore', orderId: id });
    await advance(w.store, {
      action: 'confirmSet',
      orderId: id,
      lines: [
        { productId: 'p1', qtySet: 12 },
        { productId: 'p2', qtySet: 0 },
      ],
    });
    await advance(w.owner, { action: 'bill', orderId: id });
    const result = await advance(w.owner, {
      action: 'dispatch',
      orderId: id,
      vehicleNo: 'WP CAB-1',
      driverName: 'Nimal',
    });
    const grn = (
      await company(w)
        .collection('grns')
        .doc(result.grnId as string)
        .get()
    ).data();
    expect(
      (grn?.items as { productId: string; qtySent: number }[]).map((item) => [
        item.productId,
        item.qtySent,
      ]),
    ).toEqual([['p1', 12]]);
    expect(await onHand(w, 'p1')).toBe(88);
    expect(await onHand(w, 'p2')).toBe(50);
  });
});

// -------------------------------------------------------- GRN approval hook

describe('GRN approval', () => {
  it('moves only a dispatched order that is linked to that GRN', async () => {
    const w = await world();
    const id = await orderAt(w, 'dispatched', { p1: 10 });
    const grnId = (await orderDoc(w, id)).grnId as string;
    expect(await markGrnApproved(db, w.companyId, id, 'some-other-grn')).toBe(false);
    expect(await statusOf(w, id)).toBe('dispatched');

    const placed = await place(w);
    expect(await markGrnApproved(db, w.companyId, placed, grnId)).toBe(false);
    expect(await statusOf(w, placed)).toBe('placed');

    expect(await markGrnApproved(db, w.companyId, id, grnId)).toBe(true);
    expect(await statusOf(w, id)).toBe('grn_approved');
  });

  it('tells the company when the goods are received', async () => {
    const w = await world();
    await orderAt(w, 'grn_approved', { p1: 10 });
    const notes = await company(w).collection('notifications').get();
    expect(
      notes.docs.some(
        (doc) => doc.get('status') === 'grn_approved' && doc.get('audience') === 'company',
      ),
    ).toBe(true);
  });
});

describe('stale data', () => {
  it('refuses an order whose lines are damaged', async () => {
    const w = await world();
    const id = await place(w);
    await company(w).collection('orders').doc(id).update({ items: FieldValue.delete() });
    const error = await failure(accept(w, id));
    expect(detail(error).code).toBe('damaged_order');
  });
});

export type { OrderActionResult };
