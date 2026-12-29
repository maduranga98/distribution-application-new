import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { adminDb } from '../admin';
import { readCaller } from '../auth/caller';
import type { Caller } from '../auth/policy';
import { parseInput } from '../auth/schemas';
import { materialBalanceId } from '../materials/model';
import { callable } from '../observe/log';
import { balanceId } from '../stock/locations';
import { billEntryId, cancelSchema, statusFor, storedLines, text, whole } from './model';

export type CancelResult = { receiptId: string; noop: boolean };

/**
 * Undoes a receipt that was entered wrongly: takes the goods back out of the
 * store, puts the quantities back on the order and reverses the supplier bill.
 * Refused once the bill is paid or when the goods are no longer in the store.
 * The cost the receipt set on an item is left as it is. Action: purchase.order
 */
export async function runCancelPurchaseReceipt(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<CancelResult> {
  if (caller.role !== 'owner' && caller.role !== 'manager') {
    throw new HttpsError('permission-denied', 'Only an owner or a manager cancels a receipt.');
  }
  const input = parseInput(cancelSchema, data);
  const companyRef = db.doc(`companies/${caller.companyId}`);
  const receiptRef = companyRef.collection('purchaseReceipts').doc(input.receiptId);
  const entries = companyRef.collection('companyEntries');
  const billId = billEntryId(input.receiptId);

  return db.runTransaction(async (tx): Promise<CancelResult> => {
    const [receipt, bill, payment, paymentReversal, user] = await Promise.all([
      tx.get(receiptRef),
      tx.get(entries.doc(billId)),
      tx.get(entries.doc(`pay_${billId}`)),
      tx.get(entries.doc(`rev_pay_${billId}`)),
      tx.get(companyRef.collection('users').doc(caller.uid)),
    ]);
    if (!receipt.exists) throw new HttpsError('not-found', 'That receipt does not exist.');
    if (receipt.get('status') === 'cancelled') return { receiptId: receiptRef.id, noop: true };
    if (payment.exists && !paymentReversal.exists) {
      throw new HttpsError('failed-precondition', 'This bill has been paid.');
    }

    const storeId = text(receipt.get('storeId'));
    const orderRef = companyRef.collection('purchaseOrders').doc(text(receipt.get('orderId')));
    const receiptLines = receipt.get('lines') as Record<string, unknown>[];
    const lines = receiptLines.map((line) => ({
      index: whole(line.index),
      kind: line.kind === 'product' ? ('product' as const) : ('material' as const),
      itemId: text(line.itemId),
      name: text(line.name),
      qty: whole(line.qty),
    }));
    const balanceRefs = lines.map((line) =>
      line.kind === 'material'
        ? companyRef.collection('materialBalances').doc(materialBalanceId(storeId, line.itemId))
        : companyRef.collection('stockBalances').doc(balanceId(`store_${storeId}`, line.itemId)),
    );
    const order = await tx.get(orderRef);
    const balances = await Promise.all(balanceRefs.map((ref) => tx.get(ref)));
    lines.forEach((line, position) => {
      if (whole(balances[position]?.get('qty')) < line.qty) {
        throw new HttpsError(
          'failed-precondition',
          `${line.name} is no longer all in the store, so this cannot be cancelled.`,
        );
      }
    });

    const who = {
      createdBy: caller.uid,
      createdByName: text(user.get('name')),
      createdAt: FieldValue.serverTimestamp(),
    };
    const receiptNo = text(receipt.get('receiptNo'));
    lines.forEach((line, position) => {
      if (line.kind === 'material') {
        const ref = balanceRefs[position];
        if (!ref) return;
        tx.create(
          companyRef.collection('materialMovements').doc(`${input.receiptId}_x${line.index}`),
          {
            kind: 'purchase_cancel',
            materialId: line.itemId,
            storeId,
            qty: line.qty,
            delta: -line.qty,
            unitCost: null,
            supplier: text(receipt.get('supplierName')),
            note: input.reason,
            refId: input.receiptId,
            ...who,
          },
        );
        tx.update(ref, {
          qty: whole(balances[position]?.get('qty')) - line.qty,
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        tx.create(
          companyRef.collection('stockMovements').doc(`purx_${input.receiptId}_${line.index}`),
          {
            type: 'purchase_cancel',
            productId: line.itemId,
            qty: line.qty,
            fromLocation: `store_${storeId}`,
            toLocation: null,
            refType: 'purchase',
            refId: input.receiptId,
            refNo: receiptNo,
            note: input.reason,
            distributorId: null,
            ...who,
          },
        );
      }
    });

    if (order.exists) {
      const updated = storedLines(order.get('lines')).map((line, index) => {
        const back = lines.find((entry) => entry.index === index);
        return back ? { ...line, receivedQty: Math.max(0, line.receivedQty - back.qty) } : line;
      });
      const status: unknown = order.get('status');
      tx.update(orderRef, {
        lines: updated,
        // An order that was closed by hand stays closed.
        status: status === 'closed' ? status : statusFor(updated),
        updatedBy: caller.uid,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    if (bill.exists) {
      tx.create(entries.doc(`rev_${billId}`), {
        ...bill.data(),
        amount: -whole(bill.get('amount')),
        vat: -whole(bill.get('vat')),
        reversesId: billId,
        createdBy: caller.uid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    tx.update(receiptRef, {
      status: 'cancelled',
      cancelReason: input.reason,
      cancelledBy: caller.uid,
      cancelledAt: FieldValue.serverTimestamp(),
    });
    return { receiptId: receiptRef.id, noop: false };
  });
}

/** { receiptId, reason } */
export const cancelPurchaseReceipt = onCall<unknown, Promise<CancelResult>>(
  callable('cancelPurchaseReceipt', async (request) =>
    runCancelPurchaseReceipt(readCaller(request), request.data),
  ),
);
