import { onCall } from 'firebase-functions/v2/https';
import { callable, logTrigger } from '../observe/log';
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { adminDb } from '../admin';
import { readCaller } from '../auth/caller';
import { markGrnApproved, runAdvanceOrder, type OrderActionResult } from './advance';
import { runPlaceOrder, type PlaceResult } from './place';

/**
 * The order callables. The company, role and distributor come from the
 * caller's verified claims; the request carries only the order and the
 * user's input.
 */

/** { distributorId?, clientRef, notes, lines: [{ productId, qty }] } -> a new 'placed' order. */
export const placeOrder = onCall<unknown, Promise<PlaceResult>>(
  callable('placeOrder', async (request) => runPlaceOrder(readCaller(request), request.data)),
);

/** { orderId, action, ... } -> moves the order one step; the only way an order's status changes. */
export const advanceOrder = onCall<unknown, Promise<OrderActionResult>>(
  callable('advanceOrder', async (request) => runAdvanceOrder(readCaller(request), request.data)),
);

/**
 * When a GRN that was made for an order is approved, the order becomes
 * 'grn_approved'. Retried on failure; marking an order twice changes nothing.
 */
export const onOrderGrnApproved = onDocumentUpdated(
  { document: 'companies/{companyId}/grns/{grnId}', retry: true },
  async (event) => {
    const before = event.data?.before;
    const after = event.data?.after;
    if (!before || !after) return;
    if (before.get('status') === 'approved' || after.get('status') !== 'approved') return;
    const orderId: unknown = after.get('orderId');
    if (typeof orderId !== 'string' || orderId === '') return;
    const marked = await markGrnApproved(
      adminDb(),
      event.params.companyId,
      orderId,
      event.params.grnId,
    );
    logTrigger(
      'onOrderGrnApproved',
      { ...event.params, orderId },
      marked ? 'applied' : 'duplicate',
    );
  },
);
