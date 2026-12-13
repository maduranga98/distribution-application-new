import { randomUUID } from 'node:crypto';
import { HttpsError } from 'firebase-functions/v2/https';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { colomboToday } from '../orders/billing';
import { runSetCreditHold } from './creditHold';
import { runCreditRisk } from './creditRisk';
import { runSendCreditReminders } from './reminders';

/**
 * Runs against the Firestore emulator. Customers are written without invoices
 * so the balance triggers (if the functions emulator runs them) have nothing
 * to change, and every assertion is about the state afterwards.
 */

const db = adminDb();
const TODAY = colomboToday(new Date());

type World = {
  companyId: string;
  owner: Caller;
  manager: Caller;
  d1: Caller;
  d2: Caller;
  rep: Caller;
};

const caller = (
  companyId: string,
  role: Caller['role'],
  uid: string,
  distributorId: string | null,
): Caller => ({
  uid,
  companyId,
  role,
  distributorId,
});

async function world(settings: Record<string, unknown> = {}): Promise<World> {
  const companyId = `co-${randomUUID()}`;
  const company = db.doc(`companies/${companyId}`);
  await company.set({
    name: 'Ceylon Foods',
    settings: { mode: 'principal', smsEnabled: true, ...settings },
  });
  for (const id of ['d1', 'd2']) {
    await company
      .collection('distributors')
      .doc(id)
      .set({ name: `Distributor ${id}`, active: true, balance: 0 });
  }
  const shops: [string, string, Record<string, unknown>][] = [
    ['c1', 'd1', { balance: 500_000, creditLimit: 400_000, phones: ['+94771234567'] }],
    ['c2', 'd1', { balance: 100_000, creditLimit: 400_000, phones: ['0112345678'] }],
    ['c3', 'd1', { balance: 0, creditLimit: 0, phones: ['+94771234568'] }],
    ['c9', 'd2', { balance: 900_000, creditLimit: 100_000, phones: ['+94771234569'] }],
  ];
  for (const [id, distributorId, fields] of shops) {
    await company
      .collection('customers')
      .doc(id)
      .set({ name: `Shop ${id}`, distributorId, active: true, creditDays: 14, ...fields });
  }
  return {
    companyId,
    owner: caller(companyId, 'owner', 'owner-1', null),
    manager: caller(companyId, 'manager', 'manager-1', null),
    d1: caller(companyId, 'distributor', 'dist-user-1', 'd1'),
    d2: caller(companyId, 'distributor', 'dist-user-2', 'd2'),
    rep: caller(companyId, 'rep', 'rep-1', 'd1'),
  };
}

const read = async (w: World, path: string) =>
  (await db.doc(`companies/${w.companyId}/${path}`).get()).data() ?? {};

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpsError) {
      const details = error.details as { code?: string } | undefined;
      return details?.code ?? error.code;
    }
    throw error;
  }
  return 'ok';
}

describe('setCreditHold', () => {
  it('lets the distributor of the shop hold it, audits it, and takes it off again', async () => {
    const w = await world();
    const held = await runSetCreditHold(
      w.d1,
      { customerId: 'c1', hold: true, reason: 'Cheque bounced' },
      db,
    );
    expect(held).toEqual({ customerId: 'c1', hold: true, alreadyDone: false });
    expect(await read(w, 'customers/c1')).toMatchObject({
      creditHold: true,
      creditHoldReason: 'Cheque bounced',
      creditHoldBy: 'dist-user-1',
    });

    const audit = await db
      .collection(`companies/${w.companyId}/auditLog`)
      .where('what', '==', 'customer.creditHold')
      .get();
    expect(audit.size).toBe(1);
    expect(audit.docs[0]?.data()).toMatchObject({
      customerId: 'c1',
      distributorId: 'd1',
      who: { uid: 'dist-user-1', role: 'distributor' },
    });

    const released = await runSetCreditHold(w.d1, { customerId: 'c1', hold: false }, db);
    expect(released.alreadyDone).toBe(false);
    expect(await read(w, 'customers/c1')).toMatchObject({
      creditHold: false,
      creditHoldReason: '',
    });
    const releases = await db
      .collection(`companies/${w.companyId}/auditLog`)
      .where('what', '==', 'customer.creditRelease')
      .get();
    expect(releases.size).toBe(1);
  });

  it('is a no-op when the shop is already in that state', async () => {
    const w = await world();
    await runSetCreditHold(w.owner, { customerId: 'c1', hold: true, reason: 'x' }, db);
    const again = await runSetCreditHold(
      w.owner,
      { customerId: 'c1', hold: true, reason: 'x' },
      db,
    );
    expect(again.alreadyDone).toBe(true);
    const audit = await db
      .collection(`companies/${w.companyId}/auditLog`)
      .where('what', '==', 'customer.creditHold')
      .get();
    expect(audit.size).toBe(1);
  });

  it('lets owners and managers hold any shop, and refuses everyone else', async () => {
    const w = await world();
    expect(
      (await runSetCreditHold(w.manager, { customerId: 'c9', hold: true, reason: 'x' }, db)).hold,
    ).toBe(true);
    expect(
      await codeOf(runSetCreditHold(w.d1, { customerId: 'c9', hold: true, reason: 'x' }, db)),
    ).toBe('forbidden');
    expect(
      await codeOf(runSetCreditHold(w.rep, { customerId: 'c1', hold: true, reason: 'x' }, db)),
    ).toBe('forbidden');
    expect((await read(w, 'customers/c9')).creditHold).toBe(true);
    expect((await read(w, 'customers/c1')).creditHold).toBeUndefined();
  });

  it('needs a reason to hold, and a shop that exists', async () => {
    const w = await world();
    expect(await codeOf(runSetCreditHold(w.owner, { customerId: 'c1', hold: true }, db))).toBe(
      'reason_required',
    );
    expect(
      await codeOf(runSetCreditHold(w.owner, { customerId: 'nope', hold: true, reason: 'x' }, db)),
    ).toBe('not_found');
    expect(await codeOf(runSetCreditHold(w.owner, { hold: true }, db))).toBe('invalid_request');
  });
});

describe('runCreditRisk', () => {
  it('tells the distributor about shops over their limit, once a day, and never sets a hold', async () => {
    const w = await world();
    const first = await runCreditRisk(w.companyId, TODAY, db);
    expect(first.notified).toBe(2);

    const note = await read(w, `notifications/credit_risk_d1_${TODAY}`);
    expect(note).toMatchObject({
      kind: 'credit',
      audience: 'distributor',
      distributorId: 'd1',
      count: 1,
      overLimit: 1,
    });
    expect((note.customers as { customerId: string }[]).map((c) => c.customerId)).toEqual(['c1']);
    expect(await read(w, `notifications/credit_risk_d2_${TODAY}`)).toMatchObject({
      distributorId: 'd2',
    });

    const second = await runCreditRisk(w.companyId, TODAY, db);
    expect(second.notified).toBe(0);
    for (const id of ['c1', 'c2', 'c3', 'c9'])
      expect((await read(w, `customers/${id}`)).creditHold).toBeUndefined();
  });

  it('leaves a shop that is already on hold out of the suggestions', async () => {
    const w = await world();
    await runSetCreditHold(w.owner, { customerId: 'c1', hold: true, reason: 'x' }, db);
    await runCreditRisk(w.companyId, TODAY, db);
    expect(
      (await db.doc(`companies/${w.companyId}/notifications/credit_risk_d1_${TODAY}`).get()).exists,
    ).toBe(false);
  });

  it('breaks a promise whose date passed with the balance not reduced, and keeps one that was paid down', async () => {
    const w = await world();
    const followUps = db.collection(`companies/${w.companyId}/followUps`);
    const promise = (customerId: string, balanceAtPromise: number, promisedDate: string) => ({
      distributorId: customerId === 'c9' ? 'd2' : 'd1',
      customerId,
      type: 'promise',
      status: 'open',
      dueDate: promisedDate,
      promisedDate,
      balanceAtPromise,
      note: '',
      createdBy: 'dist-user-1',
    });
    await followUps.doc('unpaid').set(promise('c1', 500_000, '2026-12-01'));
    await followUps.doc('paid-down').set(promise('c2', 300_000, '2026-12-01'));
    await followUps.doc('future').set(promise('c9', 900_000, '2999-01-01'));
    await followUps.doc('call').set({ ...promise('c1', 0, '2026-12-01'), type: 'call' });

    const report = await runCreditRisk(w.companyId, TODAY, db);
    expect(report.broken).toBe(1);
    expect(await read(w, 'followUps/unpaid')).toMatchObject({
      status: 'broken',
      updatedBy: 'system',
    });
    expect((await read(w, 'followUps/paid-down')).status).toBe('open');
    expect((await read(w, 'followUps/future')).status).toBe('open');
    expect((await read(w, 'followUps/call')).status).toBe('open');

    expect((await runCreditRisk(w.companyId, TODAY, db)).broken).toBe(0);
  });
});

describe('runSendCreditReminders', () => {
  it('queues one message per shop that owes money and has a mobile, and skips the rest', async () => {
    const w = await world({
      smsCreditReminderTemplate: 'Hi {customerName}, you owe {amount} to {distributorName}.',
    });
    const result = await runSendCreditReminders(
      w.owner,
      { customerIds: ['c1', 'c2', 'c3', 'zz'], requestId: 'req-00000001' },
      db,
    );
    expect(result.queued).toBe(1);
    expect(result.skipped).toEqual(
      expect.arrayContaining([
        { customerId: 'c2', reason: 'no_number' },
        { customerId: 'c3', reason: 'no_balance' },
        { customerId: 'zz', reason: 'not_found' },
      ]),
    );
    const log = await read(w, 'smsLog/credit_req-00000001_c1');
    expect(log).toMatchObject({
      kind: 'credit_reminder',
      to: '+94771234567',
      text: 'Hi Shop c1, you owe Rs. 5,000.00 to Distributor d1.',
      distributorId: 'd1',
    });
  });

  it('queues a shop once for the same request, and again for a new one', async () => {
    const w = await world();
    const data = { customerIds: ['c1'], requestId: 'req-00000002' };
    expect((await runSendCreditReminders(w.owner, data, db)).queued).toBe(1);
    const again = await runSendCreditReminders(w.owner, data, db);
    expect(again).toMatchObject({ queued: 0, alreadyQueued: 1 });
    expect(
      (await runSendCreditReminders(w.owner, { ...data, requestId: 'req-00000003' }, db)).queued,
    ).toBe(1);
  });

  it('keeps a distributor to its own shops', async () => {
    const w = await world();
    const result = await runSendCreditReminders(
      w.d1,
      { customerIds: ['c1', 'c9'], requestId: 'req-00000004' },
      db,
    );
    expect(result.queued).toBe(1);
    expect(result.skipped).toEqual([{ customerId: 'c9', reason: 'not_yours' }]);
    expect(
      await codeOf(
        runSendCreditReminders(w.rep, { customerIds: ['c1'], requestId: 'req-00000005' }, db),
      ),
    ).toBe('forbidden');
  });

  it('refuses when SMS is off or the request is not valid', async () => {
    const off = await world({ smsEnabled: false });
    expect(
      await codeOf(
        runSendCreditReminders(off.owner, { customerIds: ['c1'], requestId: 'req-00000006' }, db),
      ),
    ).toBe('sms_off');
    const w = await world();
    expect(
      await codeOf(
        runSendCreditReminders(w.owner, { customerIds: [], requestId: 'req-00000007' }, db),
      ),
    ).toBe('invalid_request');
    expect(
      await codeOf(runSendCreditReminders(w.owner, { customerIds: ['c1'], requestId: 'x' }, db)),
    ).toBe('invalid_request');
  });
});
