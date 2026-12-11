import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { adminDb } from '../admin';
import { counterRef, formatDocumentNumber, nextCounterValue } from '../auth/counter';
import type { Caller } from '../auth/policy';
import { MAX_QUANTITY } from '../stock/limits';
import { colomboToday, companyPriceFor, type PriceList } from './billing';
import {
  MAX_NOTE_LENGTH,
  MAX_ORDER_LINES,
  MAX_UNIT_PRICE,
  orderValue,
  type OrderItem,
  type OrderStatus,
} from './model';
import { emailOwnersNewOrder, notifyOrderEvent } from './notify';

/**
 * placeOrder: the only way an order is created. Orders come from the
 * dashboard (a distributor, or staff on a distributor's behalf) and later from
 * the rep app. The company, the distributor and the user come from the
 * caller's claims; unit prices are worked out here from the product and the
 * distributor's price list, never taken from the request.
 */

export type PlaceResult = {
  orderId: string;
  orderNo: string;
  status: OrderStatus;
  /** True when this request had already been placed (a retry of the same submit). */
  alreadyDone: boolean;
};

const ID = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);

const placeSchema = z.object({
  distributorId: ID.optional(),
  /** Chosen by the client for one submit, so a retry after a dropped connection places one order. */
  clientRef: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  notes: z.string().max(MAX_NOTE_LENGTH).default(''),
  lines: z
    .array(
      z.object({
        productId: ID,
        qty: z.number().int().min(1).max(MAX_QUANTITY),
      }),
    )
    .min(1)
    .max(MAX_ORDER_LINES),
});

const PLACING_ROLES: readonly Caller['role'][] = ['owner', 'manager', 'distributor', 'rep'];

function invalid(message: string, details?: Record<string, unknown>): HttpsError {
  return new HttpsError('invalid-argument', message, details);
}

/** The distributor the order is for, from claims for a distributor or rep, from the request for staff. */
export function resolveDistributor(caller: Caller, requested: string | undefined): string {
  if (!PLACING_ROLES.includes(caller.role)) {
    throw new HttpsError('permission-denied', 'Your role cannot place orders.');
  }
  if (caller.role === 'owner' || caller.role === 'manager') {
    if (!requested) throw invalid('Choose the distributor the order is for.');
    return requested;
  }
  if (!caller.distributorId) {
    throw new HttpsError('permission-denied', 'Your account is not linked to a distributor.');
  }
  if (requested !== undefined && requested !== caller.distributorId) {
    throw new HttpsError(
      'permission-denied',
      'You can only place orders for your own distributor.',
    );
  }
  return caller.distributorId;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function intOf(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : fallback;
}

type Priced = { companyPrice: number };

/** The price-list override of each product, or null where the list has none. */
async function readOverrides(
  tx: FirebaseFirestore.Transaction,
  listRef: FirebaseFirestore.DocumentReference,
  productIds: readonly string[],
): Promise<Map<string, number>> {
  const overrides = new Map<string, number>();
  for (let start = 0; start < productIds.length; start += 30) {
    const chunk = productIds.slice(start, start + 30);
    const snap = await tx.get(
      listRef.collection('items').where('productId', 'in', chunk).where('active', '==', true),
    );
    for (const doc of snap.docs) {
      const price: unknown = doc.get('companyPrice');
      if (typeof price === 'number' && Number.isSafeInteger(price) && price >= 0) {
        overrides.set(textOf(doc.get('productId')), price);
      }
    }
  }
  return overrides;
}

export async function runPlaceOrder(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<PlaceResult> {
  const parsed = placeSchema.safeParse(data);
  if (!parsed.success) throw invalid('The order is not valid. Check the lines and notes.');
  const input = parsed.data;
  const distributorId = resolveDistributor(caller, input.distributorId);

  const productIds = input.lines.map((line) => line.productId);
  if (new Set(productIds).size !== productIds.length) {
    throw invalid('A product can only appear once on an order.');
  }

  const companyId = caller.companyId;
  const companyRef = db.doc(`companies/${companyId}`);
  const counter = counterRef(companyId, 'order', db);
  const today = colomboToday();

  const outcome = await db.runTransaction(async (tx) => {
    const duplicate = await tx.get(
      companyRef.collection('orders').where('clientRef', '==', input.clientRef).limit(1),
    );
    const first = duplicate.docs[0];
    if (first) {
      if (first.get('createdBy') !== caller.uid) {
        throw invalid('This submit reference is already used.');
      }
      return {
        result: {
          orderId: first.id,
          orderNo: textOf(first.get('orderNo')),
          status: 'placed' as OrderStatus,
          alreadyDone: true,
        },
        facts: null,
      };
    }

    const [companySnap, distributorSnap, counterSnap, productSnaps] = await Promise.all([
      tx.get(companyRef),
      tx.get(companyRef.collection('distributors').doc(distributorId)),
      tx.get(counter),
      tx.getAll(...productIds.map((id) => companyRef.collection('products').doc(id))),
    ]);

    if (companySnap.get('settings.mode') === 'direct') {
      throw new HttpsError('failed-precondition', 'Orders are not used in direct mode.', {
        code: 'direct_mode',
      });
    }
    if (!distributorSnap.exists || distributorSnap.get('active') === false) {
      throw new HttpsError('failed-precondition', 'The distributor is missing or inactive.', {
        code: 'inactive_distributor',
      });
    }
    const unavailable = productSnaps.filter((snap) => !snap.exists || snap.get('active') === false);
    if (unavailable.length > 0) {
      throw new HttpsError('failed-precondition', 'A product on this order is not available.', {
        code: 'unavailable_product',
        productIds: unavailable.map((snap) => snap.id),
      });
    }

    const listId = textOf(distributorSnap.get('priceListId'));
    const listSnap = listId ? await tx.get(companyRef.collection('priceLists').doc(listId)) : null;
    const list: PriceList | null =
      listSnap && listSnap.exists
        ? {
            active: listSnap.get('active') !== false,
            effectiveFrom: textOf(listSnap.get('effectiveFrom')),
          }
        : null;
    const overrides =
      list && listSnap
        ? await readOverrides(tx, listSnap.ref, productIds)
        : new Map<string, number>();

    const items: OrderItem[] = [];
    for (const [index, line] of input.lines.entries()) {
      const product = productSnaps[index];
      if (!product) throw invalid('A product on this order is not available.');
      const base: Priced = { companyPrice: intOf(product.get('companyPrice'), -1) };
      const unitPrice = companyPriceFor(
        base.companyPrice,
        list,
        overrides.get(line.productId) ?? null,
        today,
      );
      if (unitPrice < 0 || unitPrice > MAX_UNIT_PRICE) {
        throw new HttpsError(
          'failed-precondition',
          `${textOf(product.get('name'))} has no valid price.`,
          {
            code: 'no_price',
            productId: line.productId,
          },
        );
      }
      items.push({
        productId: line.productId,
        code: textOf(product.get('code')),
        name: textOf(product.get('name')),
        packSize: Math.max(1, intOf(product.get('packSize'), 1)),
        baseUnit: textOf(product.get('baseUnit')) || 'pcs',
        vatApplicable: product.get('vatApplicable') !== false,
        qtyOrdered: line.qty,
        qtyAccepted: null,
        qtySet: null,
        unitPrice,
      });
    }
    const total = orderValue(items);
    if (total === null) throw invalid('The order value is too large.');

    const rawPrefix: unknown = companySnap.get('settings.orderPrefix');
    const prefix = typeof rawPrefix === 'string' && rawPrefix !== '' ? rawPrefix : 'ORD';
    const counterValue = nextCounterValue(counterSnap);
    const orderNo = formatDocumentNumber(prefix, counterValue);
    const orderRef = companyRef.collection('orders').doc();
    const distributorName = textOf(distributorSnap.get('name'));

    tx.set(counter, { value: counterValue }, { merge: true });
    tx.create(orderRef, {
      orderNo,
      distributorId,
      distributorName,
      status: 'placed',
      items,
      notes: input.notes.trim(),
      total,
      statusHistory: [
        { status: 'placed', by: caller.uid, at: Timestamp.now(), note: input.notes.trim() },
      ],
      storeId: null,
      billId: null,
      grnId: null,
      clientRef: input.clientRef,
      createdBy: caller.uid,
      createdByRole: caller.role,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return {
      result: {
        orderId: orderRef.id,
        orderNo,
        status: 'placed' as OrderStatus,
        alreadyDone: false,
      },
      facts: { id: orderRef.id, orderNo, distributorId, distributorName, lineCount: items.length },
    };
  });

  if (outcome.facts) {
    await notifyOrderEvent(db, companyId, outcome.facts, 'placed');
    await emailOwnersNewOrder(db, companyId, outcome.facts);
  }
  return outcome.result;
}
