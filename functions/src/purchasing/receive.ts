import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { adminDb } from '../admin';
import { readCaller } from '../auth/caller';
import { counterRef, formatDocumentNumber, nextCounterValue } from '../auth/counter';
import type { Caller } from '../auth/policy';
import { parseInput } from '../auth/schemas';
import { colomboDate, dayRange } from '../closing/dates';
import { materialBalanceId } from '../materials/model';
import { callable } from '../observe/log';
import {
  MAX_BILL_CENTS,
  billEntryId,
  lineAmount,
  receiveSchema,
  statusFor,
  storedLines,
  text,
  whole,
} from './model';

export type ReceiveResult = { receiptId: string; receiptNo: string; noop: boolean };

/** `date` plus a number of days, as YYYY-MM-DD in Colombo. */
function addDays(date: string, days: number): string {
  return colomboDate(new Date(dayRange(date).start.getTime() + days * 86_400_000));
}

/**
 * Receives goods on a purchase order, all in one transaction: the materials and
 * products enter company stock, the price paid becomes their cost, and what is
 * owed is written to the company accounts as an unpaid stock purchase (so it is
 * paid from Accounts and counted once). Action: purchase.receive
 */
export async function runReceivePurchase(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<ReceiveResult> {
  if (!['owner', 'manager', 'store'].includes(caller.role)) {
    throw new HttpsError('permission-denied', 'Your role cannot do this.');
  }
  const input = parseInput(receiveSchema, data);
  if (input.date > colomboDate()) {
    throw new HttpsError('invalid-argument', 'The date cannot be in the future.');
  }
  const companyRef = db.doc(`companies/${caller.companyId}`);
  const receiptRef = companyRef.collection('purchaseReceipts').doc(input.requestId);
  const orderRef = companyRef.collection('purchaseOrders').doc(input.orderId);
  const numberRef = counterRef(caller.companyId, 'purchaseReceipt', db);

  return db.runTransaction(async (tx): Promise<ReceiveResult> => {
    const [existing, company, order, store, user, counter] = await Promise.all([
      tx.get(receiptRef),
      tx.get(companyRef),
      tx.get(orderRef),
      tx.get(companyRef.collection('stores').doc(input.storeId)),
      tx.get(companyRef.collection('users').doc(caller.uid)),
      tx.get(numberRef),
    ]);
    if (existing.exists) {
      return { receiptId: receiptRef.id, receiptNo: text(existing.get('receiptNo')), noop: true };
    }
    if (!order.exists) throw new HttpsError('not-found', 'That order does not exist.');
    if (order.get('status') !== 'open' && order.get('status') !== 'partial') {
      throw new HttpsError('failed-precondition', 'Nothing more can be received on this order.');
    }
    if (!store.exists || store.get('active') === false) {
      throw new HttpsError('failed-precondition', 'That store is not active.');
    }

    const lines = storedLines(order.get('lines'));
    const received = input.lines.map(({ index, qty }) => {
      const line = lines[index];
      if (!line || qty > line.qty - line.receivedQty) {
        throw new HttpsError('failed-precondition', 'More than what is still to come.');
      }
      const ref = companyRef
        .collection(line.kind === 'material' ? 'rawMaterials' : 'products')
        .doc(line.itemId);
      return { index, qty, line, ref, amount: lineAmount(line, qty, line.unitPrice) };
    });
    const supplierId = text(order.get('supplierId'));
    const supplier = await tx.get(companyRef.collection('suppliers').doc(supplierId));
    const items = await Promise.all(received.map((item) => tx.get(item.ref)));
    const balances = await Promise.all(
      received.map((item) =>
        item.line.kind === 'material'
          ? tx.get(
              companyRef
                .collection('materialBalances')
                .doc(materialBalanceId(input.storeId, item.line.itemId)),
            )
          : null,
      ),
    );

    const goodsTotal = received.reduce((sum, item) => sum + item.amount, 0);
    const rate: unknown = company.get('settings.vatRate');
    const vatRate = typeof rate === 'number' && rate >= 0 ? rate : 18;
    const vat = order.get('addVat') === true ? Math.round((goodsTotal * vatRate) / 100) : 0;
    const total = goodsTotal + vat;
    if (!Number.isSafeInteger(total) || total > MAX_BILL_CENTS) {
      throw new HttpsError('invalid-argument', 'The amount is too large.');
    }

    const next = nextCounterValue(counter);
    const receiptNo = formatDocumentNumber('PR', next);
    const poNo = text(order.get('poNo'));
    const supplierName = text(order.get('supplierName'));
    const dueDate = addDays(input.date, whole(supplier.get('paymentTermsDays')));
    const who = {
      createdBy: caller.uid,
      createdByName: text(user.get('name')),
      createdAt: FieldValue.serverTimestamp(),
    };

    received.forEach((item, position) => {
      const { line } = item;
      if (!items[position]?.exists) {
        throw new HttpsError('failed-precondition', `${line.name} no longer exists.`);
      }
      if (line.kind === 'material') {
        const balance = balances[position];
        tx.create(
          companyRef.collection('materialMovements').doc(`${input.requestId}_${item.index}`),
          {
            kind: 'purchase',
            materialId: line.itemId,
            storeId: input.storeId,
            qty: item.qty,
            delta: item.qty,
            unitCost: line.unitPrice,
            supplier: supplierName,
            note: receiptNo,
            refId: input.requestId,
            ...who,
          },
        );
        tx.set(
          companyRef
            .collection('materialBalances')
            .doc(materialBalanceId(input.storeId, line.itemId)),
          {
            materialId: line.itemId,
            storeId: input.storeId,
            qty: whole(balance?.get('qty')) + item.qty,
            updatedAt: FieldValue.serverTimestamp(),
          },
        );
      } else {
        // onStockMovementCreated applies it to company stock.
        tx.create(
          companyRef.collection('stockMovements').doc(`pur_${input.requestId}_${item.index}`),
          {
            type: 'purchase',
            productId: line.itemId,
            qty: item.qty,
            fromLocation: null,
            toLocation: `store_${input.storeId}`,
            refType: 'purchase',
            refId: input.requestId,
            refNo: receiptNo,
            note: supplierName,
            distributorId: null,
            ...who,
          },
        );
      }
      if (line.unitPrice > 0) {
        tx.update(item.ref, {
          cost: line.unitPrice,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: caller.uid,
        });
      }
    });

    const updated = lines.map((line, index) => {
      const item = received.find((entry) => entry.index === index);
      return item ? { ...line, receivedQty: line.receivedQty + item.qty } : line;
    });
    tx.update(orderRef, {
      lines: updated,
      status: statusFor(updated),
      updatedBy: caller.uid,
      updatedAt: FieldValue.serverTimestamp(),
    });

    const billId = total > 0 ? billEntryId(input.requestId) : '';
    if (billId !== '') {
      // The shape of an expense recorded in Accounts as "pay later".
      tx.create(companyRef.collection('companyEntries').doc(billId), {
        kind: 'expense',
        date: input.date,
        amount: total,
        accountId: '',
        toAccountId: '',
        category: 'stock_purchase',
        payee: supplierName.slice(0, 120),
        note: [receiptNo, poNo, input.supplierRef].filter(Boolean).join(' · '),
        vat,
        dueDate,
        refId: '',
        reversesId: '',
        createdBy: caller.uid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    tx.create(receiptRef, {
      receiptNo,
      orderId: input.orderId,
      poNo,
      supplierId,
      supplierName,
      storeId: input.storeId,
      date: input.date,
      dueDate,
      supplierRef: input.supplierRef,
      note: input.note,
      lines: received.map((item) => ({
        index: item.index,
        kind: item.line.kind,
        itemId: item.line.itemId,
        name: item.line.name,
        unit: item.line.unit,
        qty: item.qty,
        unitPrice: item.line.unitPrice,
        amount: item.amount,
      })),
      goodsTotal,
      vat,
      total,
      billId,
      status: 'received',
      ...who,
    });
    tx.set(numberRef, { value: next }, { merge: true });
    return { receiptId: receiptRef.id, receiptNo, noop: false };
  });
}

/** { requestId, orderId, storeId, date, supplierRef?, note?, lines: [{ index, qty }] } */
export const receivePurchase = onCall<unknown, Promise<ReceiveResult>>(
  callable('receivePurchase', async (request) =>
    runReceivePurchase(readCaller(request), request.data),
  ),
);
