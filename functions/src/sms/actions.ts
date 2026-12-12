import { randomUUID } from 'node:crypto';
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import type { Caller } from '../auth/policy';
import { enqueueSms } from './enqueue';
import { processSms, type ProcessOutcome } from './process';
import { normalizeLkMobile } from './phone';
import type { SmsProvider } from './provider';

/** Resend and test-message handlers, separate from the callable wrappers so the emulator tests call them directly. */

const resendSchema = z.object({ logId: z.string().trim().min(1).max(200) });
const testSchema = z.object({ to: z.string().trim().min(1).max(30) });

function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new HttpsError('invalid-argument', 'The request is not valid.');
  return parsed.data;
}

export type SmsActionResult = { logId: string; outcome: ProcessOutcome | 'invalid_number' };

/**
 * Sends a failed message again. Owner and manager only. The attempt count
 * starts over; a dispatch message picks up the distributor's current number,
 * so fixing a wrong number and pressing resend works.
 */
export async function runResendSms(
  caller: Caller,
  data: unknown,
  db: Firestore,
  provider: SmsProvider,
): Promise<SmsActionResult> {
  if (caller.role !== 'owner' && caller.role !== 'manager') {
    throw new HttpsError('permission-denied', 'Only the owner or a manager can resend a message.', {
      code: 'forbidden',
    });
  }
  const { logId } = parse(resendSchema, data);
  const companyRef = db.doc(`companies/${caller.companyId}`);
  const ref = companyRef.collection('smsLog').doc(logId);

  const to = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'That message does not exist.');
    if (snap.get('status') !== 'failed') {
      throw new HttpsError('failed-precondition', 'Only a failed message can be resent.', {
        code: 'not_failed',
        status: snap.get('status'),
      });
    }
    let number = String(snap.get('to') ?? '');
    const distributorId = snap.get('distributorId');
    if (typeof distributorId === 'string' && distributorId !== '') {
      const distributor = await tx.get(companyRef.collection('distributors').doc(distributorId));
      const current = String(distributor.get('smsNumber') || distributor.get('phone') || '');
      if (current !== '') number = current;
    }
    const normalized = normalizeLkMobile(number);
    if (normalized === null) return null;
    tx.update(ref, {
      to: normalized,
      status: 'queued',
      attempts: 0,
      resends: FieldValue.increment(1),
      error: null,
      nextAttemptAt: Timestamp.now(),
      lockUntil: null,
    });
    return normalized;
  });
  if (to === null) return { logId, outcome: 'invalid_number' };
  const outcome = await processSms(db, caller.companyId, logId, provider);
  return { logId, outcome };
}

/** Sends one test message to one number. Owner only. The message is logged like any other. */
export async function runSendTestSms(
  caller: Caller,
  data: unknown,
  db: Firestore,
  provider: SmsProvider,
): Promise<SmsActionResult> {
  if (caller.role !== 'owner') {
    throw new HttpsError('permission-denied', 'Only the owner can send a test message.', {
      code: 'forbidden',
    });
  }
  const { to } = parse(testSchema, data);
  if (normalizeLkMobile(to) === null) {
    throw new HttpsError('invalid-argument', 'That is not a valid Sri Lankan mobile number.', {
      code: 'invalid_number',
    });
  }
  const company = await db.doc(`companies/${caller.companyId}`).get();
  const name = String(company.get('name') ?? '').trim() || 'Your distribution company';
  const text = `Test message from ${name}. SMS notifications are working.`;
  const logId = `test_${randomUUID()}`;
  await enqueueSms(db, caller.companyId, {
    id: logId,
    to,
    text,
    template: text,
    kind: 'test',
    distributorId: null,
    distributorName: '',
    orderId: null,
    orderNo: '',
  });
  const outcome = await processSms(db, caller.companyId, logId, provider);
  return { logId, outcome };
}
