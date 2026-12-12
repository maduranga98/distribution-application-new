import { randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { runResendSms, runSendTestSms } from './actions';
import { FakeProvider, type FakeOutcome } from './fakeProvider';
import { dispatchLogId, queueDispatchSms } from './onDispatch';
import { processSms } from './process';

const db = adminDb();
const MINUTE = 60_000;

type World = { companyId: string; orderId: string; owner: Caller; manager: Caller; store: Caller };

type Options = { smsEnabled?: boolean; smsNumber?: string; costPerPart?: number };

function caller(companyId: string, role: Caller['role'], uid: string): Caller {
  return { uid, companyId, role, distributorId: null };
}

/** A company with one distributor and one dispatched, billed order. */
async function world(options: Options = {}): Promise<World> {
  const companyId = `co-${randomUUID()}`;
  const orderId = `o${randomUUID().slice(0, 8)}`;
  const company = db.doc(`companies/${companyId}`);
  await company.set({
    name: 'Test Co',
    settings: {
      mode: 'principal',
      smsEnabled: options.smsEnabled ?? true,
      smsTemplate: '{distributorName}: {orderNo} / {billNo} / {amount} / {vehicleNo}',
      smsSenderId: 'TESTCO',
      ...(options.costPerPart === undefined ? {} : { smsCostPerPart: options.costPerPart }),
    },
  });
  await company
    .collection('distributors')
    .doc('d1')
    .set({
      name: 'Kandy Traders',
      active: true,
      phone: '0771111111',
      smsNumber: options.smsNumber ?? '0771234567',
    });
  await company
    .collection('invoices')
    .doc('DB-000001')
    .set({ billNo: 'DB-000001', totals: { total: 12_500_000 } });
  await company
    .collection('orders')
    .doc(orderId)
    .set({
      status: 'dispatched',
      orderNo: 'ORD-000001',
      distributorId: 'd1',
      distributorName: 'Kandy Traders',
      billId: 'DB-000001',
      dispatch: { vehicleNo: 'WP CAB-1234', driverName: 'Nimal' },
      dispatchedAt: FieldValue.serverTimestamp(),
    });
  return {
    companyId,
    orderId,
    owner: caller(companyId, 'owner', 'owner-1'),
    manager: caller(companyId, 'manager', 'manager-1'),
    store: caller(companyId, 'store', 'store-1'),
  };
}

async function log(w: World, id = dispatchLogId(w.orderId)) {
  const snap = await db.doc(`companies/${w.companyId}/smsLog/${id}`).get();
  return snap.data() as Record<string, unknown> & { nextAttemptAt: { toMillis(): number } | null };
}

async function failureNotes(w: World) {
  const snap = await db
    .collection(`companies/${w.companyId}/notifications`)
    .where('kind', '==', 'sms')
    .get();
  return snap.docs.map((doc) => doc.data());
}

function fake(...script: FakeOutcome[]): FakeProvider {
  return new FakeProvider(script);
}

describe('dispatch SMS', () => {
  it('queues the rendered message with its parts and cost, then sends it', async () => {
    const w = await world();
    const provider = fake('ok');
    expect(await queueDispatchSms(db, w.companyId, w.orderId)).toBe(true);

    const queued = await log(w);
    expect(queued).toMatchObject({
      status: 'queued',
      attempts: 0,
      to: '+94771234567',
      distributorId: 'd1',
      orderId: w.orderId,
      kind: 'dispatch',
      text: 'Kandy Traders: ORD-000001 / DB-000001 / Rs. 125,000.00 / WP CAB-1234',
      template: '{distributorName}: {orderNo} / {billNo} / {amount} / {vehicleNo}',
      parts: 1,
      encoding: 'gsm',
      senderId: 'TESTCO',
      costPerPart: 58,
    });

    expect(await processSms(db, w.companyId, dispatchLogId(w.orderId), provider)).toBe('sent');
    const sent = await log(w);
    expect(sent).toMatchObject({
      status: 'sent',
      attempts: 1,
      provider: 'fake',
      providerMessageId: 'fake-1',
      error: null,
      cost: 58,
    });
    expect(sent.sentAt).toBeTruthy();
    expect(provider.calls).toEqual([{ to: '+94771234567', text: queued.text, senderId: 'TESTCO' }]);
  });

  it('prices every part at the company rate', async () => {
    const w = await world({ costPerPart: 100 });
    await db
      .doc(`companies/${w.companyId}`)
      .update({ 'settings.smsTemplate': `${'x'.repeat(170)} {orderNo}` });
    await queueDispatchSms(db, w.companyId, w.orderId);
    await processSms(db, w.companyId, dispatchLogId(w.orderId), fake('ok'));
    expect(await log(w)).toMatchObject({ parts: 2, cost: 200, status: 'sent' });
  });

  it('sends nothing when SMS is off', async () => {
    const w = await world({ smsEnabled: false });
    expect(await queueDispatchSms(db, w.companyId, w.orderId)).toBe(false);
    const all = await db.collection(`companies/${w.companyId}/smsLog`).get();
    expect(all.empty).toBe(true);
  });

  it('does not send twice for a duplicate dispatch (idempotency key = orderId)', async () => {
    const w = await world();
    const provider = fake('ok');
    expect(await queueDispatchSms(db, w.companyId, w.orderId)).toBe(true);
    expect(await queueDispatchSms(db, w.companyId, w.orderId)).toBe(false);
    const id = dispatchLogId(w.orderId);

    // Two workers racing for the same message, then a late third.
    const outcomes = await Promise.all([
      processSms(db, w.companyId, id, provider),
      processSms(db, w.companyId, id, provider),
    ]);
    expect(outcomes.filter((outcome) => outcome === 'sent')).toHaveLength(1);
    expect(await processSms(db, w.companyId, id, provider)).toBe('skipped');
    expect(provider.calls).toHaveLength(1);
    const all = await db.collection(`companies/${w.companyId}/smsLog`).get();
    expect(all.size).toBe(1);
  });
});

describe('retries', () => {
  it('retries a transient failure after 5 minutes and then succeeds', async () => {
    const w = await world();
    const provider = fake('transient', 'ok');
    const id = dispatchLogId(w.orderId);
    await queueDispatchSms(db, w.companyId, w.orderId);
    const t0 = new Date();

    expect(await processSms(db, w.companyId, id, provider, t0)).toBe('retry');
    const failed = await log(w);
    expect(failed).toMatchObject({ status: 'queued', attempts: 1, error: 'Gateway timed out' });
    expect(failed.nextAttemptAt?.toMillis()).toBe(t0.getTime() + 5 * MINUTE);

    // Not due yet: nothing is sent.
    expect(await processSms(db, w.companyId, id, provider, new Date(t0.getTime() + MINUTE))).toBe(
      'skipped',
    );
    expect(provider.calls).toHaveLength(1);

    const later = new Date(t0.getTime() + 6 * MINUTE);
    expect(await processSms(db, w.companyId, id, provider, later)).toBe('sent');
    expect(await log(w)).toMatchObject({ status: 'sent', attempts: 2, error: null });
    expect(await failureNotes(w)).toHaveLength(0);
  });

  it('gives up after the last retry and raises a notification', async () => {
    const w = await world();
    const provider = fake('transient');
    const id = dispatchLogId(w.orderId);
    await queueDispatchSms(db, w.companyId, w.orderId);
    let now = new Date();

    const waits = [5, 30, 120];
    expect(await processSms(db, w.companyId, id, provider, now)).toBe('retry');
    for (const [index, wait] of waits.entries()) {
      const due = (await log(w)).nextAttemptAt?.toMillis() ?? 0;
      expect(due).toBe(now.getTime() + wait * MINUTE);
      now = new Date(due + 1);
      const outcome = await processSms(db, w.companyId, id, provider, now);
      expect(outcome).toBe(index === waits.length - 1 ? 'failed' : 'retry');
    }

    expect(await log(w)).toMatchObject({
      status: 'failed',
      attempts: 4,
      error: 'Gateway timed out',
      nextAttemptAt: null,
      cost: 0,
    });
    expect(provider.calls).toHaveLength(4);
    expect(
      await processSms(db, w.companyId, id, provider, new Date(now.getTime() + 999 * MINUTE)),
    ).toBe('skipped');
    expect(provider.calls).toHaveLength(4);

    const notes = await failureNotes(w);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      audience: 'company',
      orderNo: 'ORD-000001',
      distributorName: 'Kandy Traders',
      smsLogId: id,
    });
  });

  it('fails at once on a permanent error, with no retry', async () => {
    const w = await world();
    const provider = fake('permanent');
    await queueDispatchSms(db, w.companyId, w.orderId);
    const id = dispatchLogId(w.orderId);
    expect(await processSms(db, w.companyId, id, provider)).toBe('failed');
    expect(await log(w)).toMatchObject({ status: 'failed', attempts: 1, nextAttemptAt: null });
    expect(await failureNotes(w)).toHaveLength(1);
  });
});

describe('numbers', () => {
  it('rejects an invalid number early and says so on the distributor', async () => {
    const w = await world({ smsNumber: '12345' });
    const provider = fake('ok');
    await db.doc(`companies/${w.companyId}/distributors/d1`).update({ phone: '' });
    expect(await queueDispatchSms(db, w.companyId, w.orderId)).toBe(true);

    expect(await log(w)).toMatchObject({
      status: 'failed',
      attempts: 0,
      to: '12345',
      error: '"12345" is not a valid Sri Lankan mobile number.',
    });
    expect(await processSms(db, w.companyId, dispatchLogId(w.orderId), provider)).toBe('skipped');
    expect(provider.calls).toHaveLength(0);
    expect(await failureNotes(w)).toHaveLength(1);
    const distributor = await db.doc(`companies/${w.companyId}/distributors/d1`).get();
    expect(String(distributor.get('smsNumberError'))).toContain('not a valid');
  });

  it('resend uses the corrected number and clears the distributor error', async () => {
    const w = await world({ smsNumber: '12345' });
    await db.doc(`companies/${w.companyId}/distributors/d1`).update({ phone: '' });
    await queueDispatchSms(db, w.companyId, w.orderId);
    const id = dispatchLogId(w.orderId);
    const provider = fake('ok');

    // Still wrong: nothing is sent.
    expect(await runResendSms(w.owner, { logId: id }, db, provider)).toEqual({
      logId: id,
      outcome: 'invalid_number',
    });

    await db.doc(`companies/${w.companyId}/distributors/d1`).update({ smsNumber: '0719876543' });
    expect(await runResendSms(w.manager, { logId: id }, db, provider)).toEqual({
      logId: id,
      outcome: 'sent',
    });
    expect(await log(w)).toMatchObject({
      status: 'sent',
      to: '+94719876543',
      attempts: 1,
      resends: 1,
    });
  });
});

describe('resend and test messages', () => {
  it('only resends failed messages, and only for owner or manager', async () => {
    const w = await world();
    await queueDispatchSms(db, w.companyId, w.orderId);
    const id = dispatchLogId(w.orderId);
    const provider = fake('ok');
    await expect(runResendSms(w.owner, { logId: id }, db, provider)).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    await expect(runResendSms(w.store, { logId: id }, db, provider)).rejects.toBeInstanceOf(
      HttpsError,
    );
    await expect(runResendSms(w.owner, { logId: 'missing' }, db, provider)).rejects.toMatchObject({
      code: 'not-found',
    });
  });

  it('resends a failed message and sends it again', async () => {
    const w = await world();
    await queueDispatchSms(db, w.companyId, w.orderId);
    const id = dispatchLogId(w.orderId);
    await processSms(db, w.companyId, id, fake('permanent'));
    const provider = fake('ok');
    expect(await runResendSms(w.owner, { logId: id }, db, provider)).toEqual({
      logId: id,
      outcome: 'sent',
    });
    expect(await log(w)).toMatchObject({ status: 'sent', attempts: 1, resends: 1, error: null });
  });

  it('sends a test message to one number, for the owner only', async () => {
    const w = await world({ smsEnabled: false });
    const provider = fake('ok');
    await expect(
      runSendTestSms(w.manager, { to: '0771234567' }, db, provider),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(runSendTestSms(w.owner, { to: '12345' }, db, provider)).rejects.toMatchObject({
      code: 'invalid-argument',
    });

    const result = await runSendTestSms(w.owner, { to: '077 123 4567' }, db, provider);
    expect(result.outcome).toBe('sent');
    expect(provider.calls).toHaveLength(1);
    expect(provider.calls[0]).toMatchObject({ to: '+94771234567', senderId: 'TESTCO' });
    expect(await log(w, result.logId)).toMatchObject({
      kind: 'test',
      status: 'sent',
      orderId: null,
      distributorId: null,
    });
  });
});
