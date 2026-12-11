import { type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { MAX_BILL_LINES, MAX_BILL_QTY, MAX_BILL_UNIT_PRICE, type BillInputLine } from './calc';
import { issueBill, type IssuedBill } from './issue';
import { textOf } from './plan';

const ID = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);

const manualSchema = z.object({
  distributorId: ID,
  /** One id per submit, so a retried request never makes a second bill. */
  clientRef: z.string().trim().min(8).max(100),
  note: z.string().trim().max(300).default(''),
  lines: z
    .array(
      z.object({
        productId: ID,
        qty: z.number().int().min(1).max(MAX_BILL_QTY),
        unitPrice: z.number().int().min(0).max(MAX_BILL_UNIT_PRICE),
        lineDiscount: z.number().int().min(0).default(0),
      }),
    )
    .min(1)
    .max(MAX_BILL_LINES),
  creditOverride: z.object({ reason: z.string().trim().min(1).max(200) }).optional(),
});

export type ManualBillResult = IssuedBill & { alreadyDone: boolean };

/**
 * createManualBill: a bill for goods sold to a distributor without an order.
 * Owner and manager only. The product names, codes and VAT flags come from the
 * product documents; the prices are the ones the staff member entered (the
 * form starts from the distributor's price list). The bill itself is made by
 * issueBill, the same function advanceOrder uses.
 */
export async function runCreateManualBill(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<ManualBillResult> {
  if (caller.role !== 'owner' && caller.role !== 'manager') {
    throw new HttpsError('permission-denied', 'Only the owner or a manager can make a bill.', {
      code: 'forbidden',
    });
  }
  const parsed = manualSchema.safeParse(data);
  if (!parsed.success) throw new HttpsError('invalid-argument', 'The request is not valid.');
  const input = parsed.data;
  const productIds = input.lines.map((line) => line.productId);
  if (new Set(productIds).size !== productIds.length) {
    throw new HttpsError('invalid-argument', 'A product can only appear once.');
  }

  const companyRef = db.doc(`companies/${caller.companyId}`);
  return db.runTransaction(async (tx) => {
    const duplicate = await tx.get(
      companyRef.collection('invoices').where('clientRef', '==', input.clientRef).limit(1),
    );
    const first = duplicate.docs[0];
    if (first) {
      if (first.get('createdBy') !== caller.uid) {
        throw new HttpsError('invalid-argument', 'This submit reference is already used.');
      }
      const totals = first.get('totals') as IssuedBill['totals'];
      return {
        billId: first.id,
        billNo: textOf(first.get('billNo')),
        total: totals.total,
        totals,
        overridden: first.get('creditOverride') !== null,
        alreadyDone: true,
      };
    }

    const [company, productSnaps] = await Promise.all([
      tx.get(companyRef),
      tx.getAll(...productIds.map((id) => companyRef.collection('products').doc(id))),
    ]);
    const unavailable = productSnaps.filter((snap) => !snap.exists || snap.get('active') === false);
    if (unavailable.length > 0) {
      throw new HttpsError('failed-precondition', 'A product on this bill is not available.', {
        code: 'unavailable_product',
        productIds: unavailable.map((snap) => snap.id),
      });
    }

    const lines: BillInputLine[] = input.lines.map((line, index) => {
      const product = productSnaps[index];
      return {
        productId: line.productId,
        code: textOf(product?.get('code')),
        name: textOf(product?.get('name')),
        qty: line.qty,
        unitPrice: line.unitPrice,
        lineDiscount: line.lineDiscount,
        vatApplicable: product?.get('vatApplicable') !== false,
      };
    });

    const issued = await issueBill(
      { tx, db, companyRef, company, caller },
      {
        distributorId: input.distributorId,
        lines,
        order: null,
        note: input.note,
        override: input.creditOverride ?? null,
        clientRef: input.clientRef,
      },
    );
    return { ...issued, alreadyDone: false };
  });
}
