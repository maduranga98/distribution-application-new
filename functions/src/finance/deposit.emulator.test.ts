import { randomUUID } from 'node:crypto';
import { HttpsError } from 'firebase-functions/v2/https';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { colomboToday } from '../orders/billing';
import { runChequeReminders } from './chequeReminders';
import { runCreateChequeDeposit } from './deposits';
import { runSetPaymentStatus } from './status';

/**
 * Runs against the Firestore emulator. The balance triggers may run on the
 * same documents; every assertion is about the payments, the slip and the
 * adjustment, which the functions write themselves.
 */

const db = adminDb();
const TODAY = colomboToday(new Date());

type World = { companyId: string; owner: Caller; d1: Caller; d2: Caller };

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

async function world(): Promise<World> {
  const companyId = `co-${randomUUID()}`;
  const company = db.doc(`companies/${companyId}`);
  await company.set({ name: 'Ceylon Foods', settings: { mode: 'principal' } });
  for (const id of ['d1', 'd2']) {
    await company
      .collection('distributors')
      .doc(id)
      .set({ name: `Distributor ${id}`, active: true, balance: 0 });
  }
  await company
    .collection('customers')
    .doc('c1')
    .set({ name: 'Shop c1', distributorId: 'd1', active: true, balance: 0 });
  await company
    .collection('customers')
    .doc('c9')
    .set({ name: 'Shop c9', distributorId: 'd2', active: true, balance: 0 });
  return {
    companyId,
    owner: caller(companyId, 'owner', 'owner-1', null),
    d1: caller(companyId, 'distributor', 'dist-user-1', 'd1'),
    d2: caller(companyId, 'distributor', 'dist-user-2', 'd2'),
  };
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

async function putCheque(w: World, id: string, patch: Record<string, unknown> = {}): Promise<void> {
  await db.doc(`companies/${w.companyId}/payments/${id}`).set({
    type: 'customer',
    partyId: 'c1',
    distributorId: 'd1',
    amount: 100_000,
    method: 'cheque',
    status: 'received',
    chequeNo: id,
    chequeDate: addDays(TODAY, -1),
    bank: 'Sampath',
    createdBy: 'rep1',
    createdAt: new Date(),
    ...patch,
  });
}

const read = async (w: World, path: string) =>
  (await db.doc(`companies/${w.companyId}/${path}`).get()).data() ?? {};

async function failure(promise: Promise<unknown>): Promise<HttpsError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpsError) return error;
    throw error;
  }
  throw new Error('Expected the call to fail');
}

const request = (ids: string[], requestId: string, over: Record<string, unknown> = {}) => ({
  paymentIds: ids,
  bankName: 'Sampath Bank',
  accountLast4: '4321',
  date: TODAY,
  requestId,
  ...over,
});

describe('createChequeDeposit', () => {
  it('banks every cheque once, numbers the slip and audits each', async () => {
    const w = await world();
    await putCheque(w, 'q1', { amount: 100_000 });
    await putCheque(w, 'q2', { amount: 250_000, chequeDate: TODAY });

    const result = await runCreateChequeDeposit(w.d1, request(['q1', 'q2'], 'req-aaaaaaaa1'), db);
    expect(result).toMatchObject({
      depositNo: 'DEP-000001',
      chequeCount: 2,
      totalAmount: 350_000,
      alreadyDone: false,
    });

    const slip = await read(w, `chequeDeposits/${result.depositId}`);
    expect(slip).toMatchObject({
      depositNo: 'DEP-000001',
      distributorId: 'd1',
      bankName: 'Sampath Bank',
      accountLast4: '4321',
      date: TODAY,
      paymentIds: ['q1', 'q2'],
      totalAmount: 350_000,
      chequeCount: 2,
      requestId: 'req-aaaaaaaa1',
      createdBy: 'dist-user-1',
    });
    for (const id of ['q1', 'q2']) {
      expect(await read(w, `payments/${id}`)).toMatchObject({
        status: 'banked',
        chequeDepositId: result.depositId,
        statusChangedBy: 'dist-user-1',
      });
    }
    const banked = await db
      .collection(`companies/${w.companyId}/auditLog`)
      .where('what', '==', 'payment.banked')
      .get();
    expect(banked.size).toBe(2);
    const deposits = await db
      .collection(`companies/${w.companyId}/auditLog`)
      .where('what', '==', 'cheque.deposit')
      .get();
    expect(deposits.size).toBe(1);
  });

  it('is a no-op for a second identical request', async () => {
    const w = await world();
    await putCheque(w, 'q1');
    const first = await runCreateChequeDeposit(w.d1, request(['q1'], 'req-bbbbbbbb1'), db);
    const second = await runCreateChequeDeposit(w.d1, request(['q1'], 'req-bbbbbbbb1'), db);
    expect(second).toEqual({ ...first, alreadyDone: true });

    expect((await db.collection(`companies/${w.companyId}/chequeDeposits`).get()).size).toBe(1);
    const banked = await db
      .collection(`companies/${w.companyId}/auditLog`)
      .where('what', '==', 'payment.banked')
      .get();
    expect(banked.size).toBe(1);
    expect((await read(w, 'counters/deposit')).value).toBe(1);
  });

  it('numbers the next slip DEP-000002', async () => {
    const w = await world();
    await putCheque(w, 'q1');
    await putCheque(w, 'q2');
    await runCreateChequeDeposit(w.d1, request(['q1'], 'req-cccccccc1'), db);
    expect(
      (await runCreateChequeDeposit(w.d1, request(['q2'], 'req-cccccccc2'), db)).depositNo,
    ).toBe('DEP-000002');
  });

  it('rejects a mixed list whole and changes nothing', async () => {
    const w = await world();
    await putCheque(w, 'ok');
    await putCheque(w, 'already', { status: 'banked' });
    await putCheque(w, 'bounced', { status: 'bounced' });
    await putCheque(w, 'cancelled', { status: 'cancelled' });
    await putCheque(w, 'future', { chequeDate: addDays(TODAY, 3) });

    const error = await failure(
      runCreateChequeDeposit(
        w.d1,
        request(['ok', 'already', 'bounced', 'cancelled', 'future'], 'req-dddddddd1'),
        db,
      ),
    );
    expect(error.code).toBe('failed-precondition');
    const details = error.details as {
      code: string;
      offenders: { paymentId: string; reason: string }[];
    };
    expect(details.code).toBe('deposit_rejected');
    expect(details.offenders).toEqual([
      { paymentId: 'already', reason: 'banked' },
      { paymentId: 'bounced', reason: 'bounced' },
      { paymentId: 'cancelled', reason: 'cancelled' },
      { paymentId: 'future', reason: 'post_dated' },
    ]);

    expect((await read(w, 'payments/ok')).status).toBe('received');
    expect((await read(w, 'payments/ok')).chequeDepositId).toBeUndefined();
    expect((await db.collection(`companies/${w.companyId}/chequeDeposits`).get()).size).toBe(0);
    expect((await db.doc(`companies/${w.companyId}/counters/deposit`).get()).exists).toBe(false);
  });

  it('keeps a distributor to its own shops cheques, and staff to one distributor per slip', async () => {
    const w = await world();
    await putCheque(w, 'mine');
    await putCheque(w, 'theirs', { partyId: 'c9', distributorId: 'd2' });

    const denied = await failure(
      runCreateChequeDeposit(w.d1, request(['mine', 'theirs'], 'req-eeeeeeee1'), db),
    );
    expect((denied.details as { offenders: unknown[] }).offenders).toEqual([
      { paymentId: 'theirs', reason: 'not_yours' },
    ]);

    const mixed = await failure(
      runCreateChequeDeposit(w.owner, request(['mine', 'theirs'], 'req-eeeeeeee2'), db),
    );
    expect((mixed.details as { offenders: unknown[] }).offenders).toEqual([
      { paymentId: 'theirs', reason: 'other_distributor' },
    ]);

    const ok = await runCreateChequeDeposit(w.owner, request(['theirs'], 'req-eeeeeeee3'), db);
    expect((await read(w, `chequeDeposits/${ok.depositId}`)).distributorId).toBe('d2');
  });

  it('refuses another distributor reusing a request id, and invalid requests', async () => {
    const w = await world();
    await putCheque(w, 'q1');
    await runCreateChequeDeposit(w.d1, request(['q1'], 'req-ffffffff1'), db);
    const stolen = await failure(
      runCreateChequeDeposit(w.d2, request(['q1'], 'req-ffffffff1'), db),
    );
    expect(stolen.code).toBe('permission-denied');

    const bad = async (data: Record<string, unknown>) =>
      (await failure(runCreateChequeDeposit(w.d1, data, db))).details;
    expect(await bad(request(['q1'], 'req-ffffffff2', { accountLast4: '12345678' }))).toEqual({
      code: 'invalid_request',
    });
    expect(await bad(request([], 'req-ffffffff3'))).toEqual({ code: 'invalid_request' });
    expect(await bad(request(['q1'], 'x'))).toEqual({ code: 'invalid_request' });
    expect(await bad(request(['q1'], 'req-ffffffff4', { date: addDays(TODAY, 1) }))).toEqual({
      code: 'invalid_date',
    });
    const rep = caller(w.companyId, 'rep', 'rep-1', 'd1');
    expect(
      (await failure(runCreateChequeDeposit(rep, request(['q1'], 'req-ffffffff5'), db))).code,
    ).toBe('permission-denied');
  });

  it('never stores a full account number on the slip', async () => {
    const w = await world();
    await putCheque(w, 'q1');
    const result = await runCreateChequeDeposit(
      w.d1,
      request(['q1'], 'req-gggggggg1', { accountLast4: undefined }),
      db,
    );
    expect((await read(w, `chequeDeposits/${result.depositId}`)).accountLast4).toBeUndefined();
  });
});

describe('a bounced cheque with a charge', () => {
  it('records the date and fee and charges the shop once, as a correction', async () => {
    const w = await world();
    await putCheque(w, 'b1');
    const first = await runSetPaymentStatus(
      w.d1,
      {
        paymentId: 'b1',
        status: 'bounced',
        reason: 'Refer to drawer',
        bounceCharge: 15_000,
        bouncedAt: addDays(TODAY, -1),
      },
      db,
    );
    expect(first).toEqual({ paymentId: 'b1', status: 'bounced', alreadyDone: false });
    expect(await read(w, 'payments/b1')).toMatchObject({
      status: 'bounced',
      bounceCharge: 15_000,
      bouncedAt: addDays(TODAY, -1),
    });
    expect(await read(w, 'balanceAdjustments/bounce_b1')).toMatchObject({
      type: 'correction',
      partyType: 'customer',
      customerId: 'c1',
      distributorId: 'd1',
      amount: 15_000,
      reason: 'Bounce charge',
      paymentId: 'b1',
      createdBy: 'dist-user-1',
    });

    const again = await runSetPaymentStatus(
      w.d1,
      { paymentId: 'b1', status: 'bounced', reason: 'Refer to drawer', bounceCharge: 15_000 },
      db,
    );
    expect(again.alreadyDone).toBe(true);
    const charges = await db
      .collection(`companies/${w.companyId}/balanceAdjustments`)
      .where('paymentId', '==', 'b1')
      .get();
    expect(charges.size).toBe(1);
  });

  it('adds no charge when none is entered, and defaults the date to today', async () => {
    const w = await world();
    await putCheque(w, 'b1');
    await runSetPaymentStatus(
      w.owner,
      { paymentId: 'b1', status: 'bounced', reason: 'Refer to drawer' },
      db,
    );
    expect(await read(w, 'payments/b1')).toMatchObject({ status: 'bounced', bouncedAt: TODAY });
    expect((await read(w, 'payments/b1')).bounceCharge).toBeUndefined();
    expect(
      (await db.doc(`companies/${w.companyId}/balanceAdjustments/bounce_b1`).get()).exists,
    ).toBe(false);
  });

  it('refuses a charge on anything but a bounce, a future date and a negative charge', async () => {
    const w = await world();
    await putCheque(w, 'b1');
    const code = async (data: Record<string, unknown>) =>
      (
        (await failure(runSetPaymentStatus(w.owner, { paymentId: 'b1', ...data }, db))).details as {
          code: string;
        }
      ).code;
    expect(await code({ status: 'banked', bounceCharge: 100 })).toBe('bounce_only');
    expect(await code({ status: 'cancelled', reason: 'x', bouncedAt: TODAY })).toBe('bounce_only');
    expect(await code({ status: 'bounced', reason: 'x', bouncedAt: addDays(TODAY, 2) })).toBe(
      'invalid_date',
    );
    expect(await code({ status: 'bounced', reason: 'x', bounceCharge: -5 })).toBe(
      'invalid_request',
    );
    expect((await read(w, 'payments/b1')).status).toBe('received');
  });
});

describe('runChequeReminders', () => {
  it('writes one due and one stale notification per distributor, once a day', async () => {
    const w = await world();
    await putCheque(w, 'today', { chequeDate: TODAY });
    await putCheque(w, 'tomorrow', { chequeDate: addDays(TODAY, 1) });
    await putCheque(w, 'stale', { chequeDate: addDays(TODAY, -10) });
    await putCheque(w, 'banked', { chequeDate: TODAY, status: 'banked' });
    await putCheque(w, 'other', { chequeDate: TODAY, distributorId: 'd2', partyId: 'c9' });

    expect(await runChequeReminders(w.companyId, TODAY, db)).toBe(3);
    expect(await read(w, `notifications/cheques_due_d1_${TODAY}`)).toMatchObject({
      kind: 'cheques',
      type: 'due',
      audience: 'distributor',
      distributorId: 'd1',
      count: 2,
      dueToday: 1,
      dueTomorrow: 1,
    });
    expect(await read(w, `notifications/cheques_stale_d1_${TODAY}`)).toMatchObject({
      type: 'stale',
      count: 1,
      chequeIds: ['stale'],
    });
    expect(await read(w, `notifications/cheques_due_d2_${TODAY}`)).toMatchObject({
      distributorId: 'd2',
      count: 1,
    });
    expect(await runChequeReminders(w.companyId, TODAY, db)).toBe(0);
  });
});
