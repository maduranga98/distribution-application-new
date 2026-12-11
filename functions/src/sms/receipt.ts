import { FieldValue } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { onRequest } from 'firebase-functions/v2/https';
import { adminDb } from '../admin';
import { DIALOG_DLR_TOKEN } from './config';
import { mapReceiptStatus, tokensMatch } from './delivery';
import { parseDialogMessageId } from './dialogProvider';
import { notifySmsFailed } from './notifyFailure';

/**
 * smsDeliveryReceipt: the HTTPS endpoint a gateway calls with a delivery
 * receipt. It must carry the shared token (`x-webhook-token` header or `token`
 * query parameter, from the DIALOG_DLR_TOKEN secret). It finds the log entry by
 * the gateway's message id and sets 'delivered', or 'failed' for a failure
 * report. It never downgrades a delivered message and always answers 200 for an
 * authenticated receipt, so the gateway does not retry one we cannot match.
 *
 * Whether and how Dialog posts receipts is unconfirmed; see functions/src/sms/README.md.
 */

function pick(body: unknown, query: unknown, keys: string[]): unknown {
  for (const source of [body, query]) {
    if (typeof source !== 'object' || source === null) continue;
    for (const key of keys) {
      const value = (source as Record<string, unknown>)[key];
      if (value !== undefined && value !== '') return value;
    }
  }
  return undefined;
}

export const smsDeliveryReceipt = onRequest({ secrets: [DIALOG_DLR_TOKEN] }, async (req, res) => {
  if (req.method !== 'POST' && req.method !== 'GET') {
    res.status(405).send('Method not allowed');
    return;
  }
  const header = req.get('x-webhook-token') ?? '';
  const queryToken = typeof req.query.token === 'string' ? req.query.token : '';
  if (!tokensMatch(header || queryToken, DIALOG_DLR_TOKEN.value())) {
    res.status(401).send('Unauthorized');
    return;
  }

  const body: unknown = req.body;
  const messageId =
    parseDialogMessageId(body) ||
    String(pick(body, req.query, ['messageId', 'message_id', 'msgId', 'requestId', 'id']) ?? '');
  const status = mapReceiptStatus(pick(body, req.query, ['status', 'deliveryStatus', 'state']));
  if (messageId === '' || status === null) {
    res.status(200).json({ ok: true, matched: false });
    return;
  }

  try {
    const db = adminDb();
    const found = await db
      .collectionGroup('smsLog')
      .where('providerMessageId', '==', messageId)
      .limit(1)
      .get();
    const doc = found.docs[0];
    if (!doc) {
      res.status(200).json({ ok: true, matched: false });
      return;
    }
    const current = doc.get('status');
    if (current === 'delivered' || current === 'failed' || current === 'queued') {
      res.status(200).json({ ok: true, matched: true, changed: false });
      return;
    }
    if (status === 'delivered') {
      await doc.ref.update({ status: 'delivered', deliveredAt: FieldValue.serverTimestamp() });
    } else {
      const error = 'The gateway reported that the message was not delivered.';
      await doc.ref.update({ status: 'failed', error });
      await notifySmsFailed(db, doc.ref.parent.parent?.id ?? '', {
        logId: doc.id,
        distributorId: (doc.get('distributorId') as string | null) ?? null,
        distributorName: String(doc.get('distributorName') ?? ''),
        orderId: (doc.get('orderId') as string | null) ?? null,
        orderNo: String(doc.get('orderNo') ?? ''),
        error,
      });
    }
    res.status(200).json({ ok: true, matched: true, changed: true });
  } catch (error) {
    logger.error('SMS delivery receipt failed', { error });
    res.status(500).send('Error');
  }
});
