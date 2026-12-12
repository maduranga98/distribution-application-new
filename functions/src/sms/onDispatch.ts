import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { logTrigger } from '../observe/log';
import { adminDb } from '../admin';
import { SENDING_SECRETS } from './config';
import { renderDispatchSms } from './dispatchMessage';
import { enqueueSms } from './enqueue';

/**
 * onDispatch: when an order reaches 'dispatched' (or goes straight to
 * 'grn_approved' because the goods were received first), queues the dispatch
 * SMS. The log id is `dispatch_{orderId}`, so a repeated trigger, a repeated
 * dispatch or a replayed event queues the message once.
 */

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

const SENT_STATUSES = ['dispatched', 'grn_approved'];

export function dispatchLogId(orderId: string): string {
  return `dispatch_${orderId}`;
}

/** Queues the dispatch SMS for an order. Returns false when SMS is off or the order has no distributor. */
export async function queueDispatchSms(
  db: Firestore,
  companyId: string,
  orderId: string,
): Promise<boolean> {
  const companyRef = db.doc(`companies/${companyId}`);
  const [company, order] = await Promise.all([
    companyRef.get(),
    companyRef.collection('orders').doc(orderId).get(),
  ]);
  if (!order.exists || company.get('settings.smsEnabled') !== true) return false;
  const distributorId = text(order.get('distributorId'));
  if (distributorId === '') return false;

  const billId = text(order.get('billId'));
  const [distributor, bill] = await Promise.all([
    companyRef.collection('distributors').doc(distributorId).get(),
    billId === '' ? Promise.resolve(null) : companyRef.collection('invoices').doc(billId).get(),
  ]);
  const distributorName = text(order.get('distributorName')) || text(distributor.get('name'));
  const orderNo = text(order.get('orderNo'));
  const dispatchedAt = order.get('dispatchedAt');
  const total: unknown = bill?.get('totals.total');

  const message = renderDispatchSms(text(company.get('settings.smsTemplate')), {
    distributorName,
    orderNo,
    billNo: bill?.exists ? text(bill.get('billNo')) || billId : '',
    total: typeof total === 'number' && Number.isSafeInteger(total) ? total : 0,
    dispatchedAt: dispatchedAt instanceof Timestamp ? dispatchedAt.toDate() : new Date(),
    vehicleNo: text(order.get('dispatch.vehicleNo')),
  });

  const result = await enqueueSms(db, companyId, {
    id: dispatchLogId(orderId),
    to: text(distributor.get('smsNumber')) || text(distributor.get('phone')),
    text: message.text,
    template: message.template,
    kind: 'dispatch',
    distributorId,
    distributorName,
    orderId,
    orderNo,
  });

  // Show the problem where the owner will look for it: on the distributor record.
  if (result.invalidNumber) {
    await distributor.ref.update({
      smsNumberError: 'The SMS number is missing or not a valid Sri Lankan mobile number.',
    });
  } else if (distributor.get('smsNumberError') !== undefined) {
    await distributor.ref.update({ smsNumberError: null });
  }
  return result.created;
}

export const onDispatch = onDocumentUpdated(
  // retry: the dispatch message has a fixed id per order, so a retry cannot queue a second one.
  { document: 'companies/{companyId}/orders/{orderId}', secrets: SENDING_SECRETS, retry: true },
  async (event) => {
    const before = event.data?.before.get('status') as string | undefined;
    const after = event.data?.after.get('status') as string | undefined;
    if (!after || !SENT_STATUSES.includes(after) || SENT_STATUSES.includes(before ?? '')) return;
    const { companyId, orderId } = event.params;
    try {
      const created = await queueDispatchSms(adminDb(), companyId, orderId);
      logTrigger('onDispatch', event.params, created ? 'applied' : 'duplicate');
    } catch (error) {
      // Throw so the event is retried; the idempotent id makes a retry safe.
      logger.error('Dispatch SMS could not be queued', { companyId, orderId, error });
      throw error;
    }
  },
);
