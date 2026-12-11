import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import type { OrderStatus } from './model';

/**
 * Order notifications: the in-app bell and the optional owner email.
 *
 * Each event writes one document per audience to
 * companies/{companyId}/notifications. The id is built from the order, the
 * status and the audience, so a retried function never makes a second one.
 * The dashboard turns the structured fields into text (so it can be
 * translated); nothing here holds display text except the owner email.
 *
 * Notifications are sent after the order change has committed and never
 * throw: a failed notification must not undo an order that has moved.
 */

export type Audience = 'company' | 'store' | 'distributor';

export type OrderFacts = {
  id: string;
  orderNo: string;
  distributorId: string;
  distributorName: string;
  lineCount: number;
};

/** Who is told when an order reaches `status`. Withdrawn orders also tell the other side. */
export function audiencesFor(status: OrderStatus, byDistributor: boolean): Audience[] {
  switch (status) {
    case 'placed':
      return ['company'];
    case 'accepted':
      return ['distributor'];
    case 'sent_to_store':
      return ['store'];
    case 'set':
      return ['company'];
    case 'billed':
    case 'dispatched':
      return ['distributor'];
    case 'grn_approved':
      return ['company'];
    case 'rejected':
      return ['distributor'];
    case 'cancelled':
      return byDistributor ? ['company'] : ['distributor'];
  }
}

const ALREADY_EXISTS = 6;

function isAlreadyExists(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === ALREADY_EXISTS
  );
}

/** Writes the in-app notifications of one order event. Returns how many were created. */
export async function notifyOrderEvent(
  db: Firestore,
  companyId: string,
  order: OrderFacts,
  status: OrderStatus,
  options: { byDistributor?: boolean } = {},
): Promise<number> {
  let created = 0;
  try {
    for (const audience of audiencesFor(status, options.byDistributor === true)) {
      try {
        await db
          .doc(`companies/${companyId}/notifications/${order.id}_${status}_${audience}`)
          .create({
            kind: 'order',
            audience,
            distributorId: order.distributorId,
            distributorName: order.distributorName,
            orderId: order.id,
            orderNo: order.orderNo,
            status,
            lineCount: order.lineCount,
            createdAt: FieldValue.serverTimestamp(),
          });
        created += 1;
      } catch (error) {
        if (!isAlreadyExists(error)) throw error;
      }
    }
  } catch (error) {
    logger.error('Order notification failed', { companyId, orderId: order.id, status, error });
  }
  return created;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export type EmailOutcome = 'queued' | 'disabled' | 'no_recipient' | 'failed';

/** The subject and plain-text body of the new-order email. */
export function newOrderEmail(
  order: OrderFacts,
  companyName: string,
): { subject: string; text: string } {
  return {
    subject: `New order ${order.orderNo} from ${order.distributorName}`,
    text: [
      `${companyName}: a new order is waiting for you.`,
      '',
      `Order: ${order.orderNo}`,
      `Distributor: ${order.distributorName}`,
      `Lines: ${order.lineCount}`,
    ].join('\n'),
  };
}

/**
 * Queues an email to the company owners for a new order, when the company has
 * switched it on (settings.orderEmailEnabled). The message is a document in the
 * `mail` collection, which the Firebase "Trigger Email from Firestore"
 * extension sends (see the README). Never throws.
 */
export async function emailOwnersNewOrder(
  db: Firestore,
  companyId: string,
  order: OrderFacts,
): Promise<EmailOutcome> {
  try {
    const companySnap = await db.doc(`companies/${companyId}`).get();
    if (companySnap.get('settings.orderEmailEnabled') !== true) return 'disabled';

    const owners = await db
      .collection(`companies/${companyId}/users`)
      .where('role', '==', 'owner')
      .get();
    const to = owners.docs
      .filter((doc) => doc.get('active') !== false)
      .map((doc) => textOf(doc.get('email')))
      .filter((address) => address !== '');
    if (to.length === 0) return 'no_recipient';

    const message = newOrderEmail(order, textOf(companySnap.get('name')) || 'Distribution');
    try {
      await db.doc(`mail/order_${companyId}_${order.id}`).create({
        to,
        message: { subject: message.subject, text: message.text },
        companyId,
        orderId: order.id,
        createdAt: FieldValue.serverTimestamp(),
      });
    } catch (error) {
      if (!isAlreadyExists(error)) throw error;
    }
    return 'queued';
  } catch (error) {
    logger.error('Order email failed', { companyId, orderId: order.id, error });
    return 'failed';
  }
}
