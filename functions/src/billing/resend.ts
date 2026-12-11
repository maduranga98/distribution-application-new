import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import type { BillHistoryEntry } from './issue';
import { noticeEmail, noticeSms, type NoticeFacts } from './notice';
import { BILL_TYPE, intOr, textOf } from './plan';

const resendSchema = z.object({ billId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/) });

export type NoticeChannel = 'email' | 'sms';
export type ResendNoticeResult = { billId: string; channels: NoticeChannel[] };

/**
 * resendBillNotice: tells the distributor about a bill again. The email goes
 * to the `mail` collection (sent by the Trigger Email extension) when the
 * distributor has an address; the SMS goes to the company's smsOutbox when
 * SMS is switched on and the distributor has a number. Each send gets its own
 * id (bill number and send count), so a repeat of the same click is not
 * doubled but a deliberate second resend is. With no channel nothing is
 * recorded and the caller is told why.
 */
export async function runResendBillNotice(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<ResendNoticeResult> {
  if (caller.role !== 'owner' && caller.role !== 'manager') {
    throw new HttpsError('permission-denied', 'You cannot send bill notices.', { code: 'forbidden' });
  }
  const parsed = resendSchema.safeParse(data);
  if (!parsed.success) throw new HttpsError('invalid-argument', 'The request is not valid.');
  const { billId } = parsed.data;
  const companyRef = db.doc(`companies/${caller.companyId}`);
  const billRef = companyRef.collection('invoices').doc(billId);

  return db.runTransaction(async (tx) => {
    const [company, billSnap] = await Promise.all([tx.get(companyRef), tx.get(billRef)]);
    if (!billSnap.exists || billSnap.get('type') !== BILL_TYPE) {
      throw new HttpsError('not-found', 'Bill not found.');
    }
    if (billSnap.get('status') === 'cancelled') {
      throw new HttpsError('failed-precondition', 'A cancelled bill cannot be sent.', {
        code: 'cancelled',
      });
    }
    const distributorId = textOf(billSnap.get('distributorId'));
    const distributor = await tx.get(companyRef.collection('distributors').doc(distributorId));

    const email = textOf(distributor.get('email')).trim();
    const sms = (textOf(distributor.get('smsNumber')) || textOf(distributor.get('phone'))).trim();
    const smsOn = company.get('settings.smsEnabled') === true && sms !== '';
    const channels: NoticeChannel[] = [...(email !== '' ? (['email'] as const) : []), ...(smsOn ? (['sms'] as const) : [])];
    if (channels.length === 0) {
      throw new HttpsError('failed-precondition', 'The distributor has no email address or SMS number.', {
        code: 'no_channel',
      });
    }

    const billNo = textOf(billSnap.get('billNo')) || billId;
    const facts: NoticeFacts = {
      billNo,
      orderNo: textOf(billSnap.get('orderNo')),
      companyName: textOf(company.get('name')) || 'Distribution',
      distributorName: textOf(billSnap.get('distributorName')) || textOf(distributor.get('name')),
      total: intOr(billSnap.get('totals.total'), 0),
      issueDate: textOf(billSnap.get('issueDate')),
      dueDate: textOf(billSnap.get('dueDate')),
    };
    const sendNo = intOr(billSnap.get('noticeCount'), 0) + 1;
    const key = `bill_${caller.companyId}_${billNo}_${sendNo}`;

    if (email !== '') {
      const message = noticeEmail(facts);
      tx.create(db.doc(`mail/${key}`), {
        to: [email],
        message: { subject: message.subject, text: message.text },
        companyId: caller.companyId,
        billId,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    if (smsOn) {
      tx.create(companyRef.collection('smsOutbox').doc(`bill_${billNo}_${sendNo}`), {
        to: sms,
        text: noticeSms(facts),
        refType: 'bill',
        refId: billId,
        source: 'bill.notice',
        status: 'queued',
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    const history: unknown = billSnap.get('history');
    const entry: BillHistoryEntry = {
      type: 'notice_sent',
      by: caller.uid,
      at: Timestamp.now(),
      note: channels.join(', '),
    };
    tx.update(billRef, {
      noticeCount: sendNo,
      history: [...(Array.isArray(history) ? (history as BillHistoryEntry[]) : []), entry],
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { billId, channels };
  });
}
