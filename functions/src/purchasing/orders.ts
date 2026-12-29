import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { adminDb } from '../admin';
import { readCaller } from '../auth/caller';
import { counterRef, formatDocumentNumber, nextCounterValue } from '../auth/counter';
import type { Caller } from '../auth/policy';
import { parseInput } from '../auth/schemas';
import { callable } from '../observe/log';
import {
  MAX_BILL_CENTS,
  closeSchema,
  lineAmount,
  orderSchema,
  storedLines,
  text,
  type StoredLine,
} from './model';

export type OrderResult = { orderId: string; poNo: string };

function requireBuyer(caller: Caller) {
  if (caller.role !== 'owner' && caller.role !== 'manager') {
    throw new HttpsError('permission-denied', 'Only an owner or a manager orders from suppliers.');
  }
}

/**
 * Creates a purchase order, or changes one nothing has arrived on. Names and
 * units are copied from the records, never taken from the client.
 * Action: purchase.order
 */
export async function runSavePurchaseOrder(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<OrderResult> {
  requireBuyer(caller);
  const input = parseInput(orderSchema, data);
  const companyRef = db.doc(`companies/${caller.companyId}`);
  const orderRef = companyRef.collection('purchaseOrders').doc(input.orderId);
  const numberRef = counterRef(caller.companyId, 'purchaseOrder', db);

  return db.runTransaction(async (tx): Promise<OrderResult> => {
    const [company, order, supplier, counter, user] = await Promise.all([
      tx.get(companyRef),
      tx.get(orderRef),
      tx.get(companyRef.collection('suppliers').doc(input.supplierId)),
      tx.get(numberRef),
      tx.get(companyRef.collection('users').doc(caller.uid)),
    ]);
    if (company.get('settings.mode') === 'direct') {
      throw new HttpsError('failed-precondition', 'Purchasing is for companies with distributors.');
    }
    if (!supplier.exists || supplier.get('active') === false) {
      throw new HttpsError('failed-precondition', 'That supplier is not active.');
    }
    if (
      order.exists &&
      (order.get('status') !== 'open' ||
        storedLines(order.get('lines')).some((line) => line.receivedQty > 0))
    ) {
      throw new HttpsError('failed-precondition', 'This order can no longer be changed.');
    }

    const items = await Promise.all(
      input.lines.map((line) =>
        tx.get(
          companyRef
            .collection(line.kind === 'material' ? 'rawMaterials' : 'products')
            .doc(line.itemId),
        ),
      ),
    );
    let total = 0;
    const lines: StoredLine[] = input.lines.map((line, index) => {
      const item = items[index];
      if (!item?.exists || item.get('active') === false) {
        throw new HttpsError('failed-precondition', 'An item on the order is not active.');
      }
      const stored: StoredLine = {
        kind: line.kind,
        itemId: line.itemId,
        name: text(item.get('name')),
        unit: text(item.get(line.kind === 'material' ? 'unit' : 'baseUnit')) || 'pcs',
        qty: line.qty,
        receivedQty: 0,
        unitPrice: line.unitPrice,
      };
      total += lineAmount(stored, line.qty, line.unitPrice);
      return stored;
    });
    if (!Number.isSafeInteger(total) || total > MAX_BILL_CENTS) {
      throw new HttpsError('invalid-argument', 'The order total is too large.');
    }

    let poNo = text(order.get('poNo'));
    if (!order.exists) {
      const next = nextCounterValue(counter);
      poNo = formatDocumentNumber('PO', next);
      tx.set(numberRef, { value: next }, { merge: true });
    }
    const fields = {
      supplierId: input.supplierId,
      supplierName: text(supplier.get('name')),
      date: input.date,
      expectedDate: input.expectedDate,
      addVat: input.addVat,
      note: input.note,
      lines,
      total,
      updatedBy: caller.uid,
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (order.exists) tx.update(orderRef, fields);
    else {
      tx.create(orderRef, {
        ...fields,
        poNo,
        status: 'open',
        createdBy: caller.uid,
        createdByName: text(user.get('name')),
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    return { orderId: orderRef.id, poNo };
  });
}

/**
 * Stops an order: cancelled when nothing has arrived, closed when some has.
 * Action: purchase.order
 */
export async function runClosePurchaseOrder(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<{ orderId: string; status: 'closed' | 'cancelled' }> {
  requireBuyer(caller);
  const { orderId } = parseInput(closeSchema, data);
  const orderRef = db.doc(`companies/${caller.companyId}/purchaseOrders/${orderId}`);
  return db.runTransaction(async (tx) => {
    const order = await tx.get(orderRef);
    if (!order.exists) throw new HttpsError('not-found', 'That order does not exist.');
    const current: unknown = order.get('status');
    if (current === 'closed' || current === 'cancelled') return { orderId, status: current };
    if (current === 'received') {
      throw new HttpsError('failed-precondition', 'Everything on this order has arrived.');
    }
    const status = current === 'partial' ? ('closed' as const) : ('cancelled' as const);
    tx.update(orderRef, {
      status,
      updatedBy: caller.uid,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { orderId, status };
  });
}

/** { orderId, supplierId, date, expectedDate?, addVat, note?, lines } */
export const savePurchaseOrder = onCall<unknown, Promise<OrderResult>>(
  callable('savePurchaseOrder', async (request) =>
    runSavePurchaseOrder(readCaller(request), request.data),
  ),
);

/** { orderId } */
export const closePurchaseOrder = onCall(
  callable('closePurchaseOrder', async (request) =>
    runClosePurchaseOrder(readCaller(request), request.data),
  ),
);
