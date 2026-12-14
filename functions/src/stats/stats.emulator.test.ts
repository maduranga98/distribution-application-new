import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import { rebuildMarketReturnStats } from './rebuildMarketReturns';
import {
  applyAttendanceStats,
  applyBalanceChanges,
  applyInvoiceStats,
  applyMarketReturnStats,
  applyPaymentStats,
  applySmsStats,
  reverseInvoiceStats,
  reversePaymentStats,
} from './apply';

/**
 * Runs against the Firestore emulator. The functions emulator may run the real
 * triggers on the same documents; the markers make the totals the same
 * whichever runs first, so every assertion is about the state afterwards.
 * These tests call the appliers directly, on documents they never create.
 */

const db = adminDb();
const DAY = '2026-12-10';

function companyId(): string {
  return `co-${randomUUID()}`;
}

async function stats(company: string, scope: string): Promise<Record<string, unknown>> {
  const snap = await db.doc(`companies/${company}/dailyStats/${DAY}_${scope}`).get();
  return snap.data() ?? {};
}

const sale = {
  type: 'sale',
  distributorId: 'd1',
  repId: 'rep1',
  routeId: 'r1',
  total: 150_000,
  paymentType: 'credit',
  issueDate: DAY,
  lines: [{ productId: 'p1', qty: 3, lineTotal: 150_000 }],
};

describe('invoice stats', () => {
  it('counts a sale in the company, distributor and rep documents, once', async () => {
    const co = companyId();
    expect((await applyInvoiceStats(co, 'inv1', sale)).status).toBe('applied');
    expect((await applyInvoiceStats(co, 'inv1', sale)).status).toBe('duplicate');

    const company = await stats(co, 'company');
    expect(company).toMatchObject({ sales: 150_000, salesCount: 1, creditSales: 150_000, scope: 'company', distributorId: '' });
    expect(company.byProduct).toEqual({ p1: { qty: 3, sales: 150_000 } });
    expect(company.byDistributor).toMatchObject({ d1: { sales: 150_000 } });
    expect(await stats(co, 'd_d1')).toMatchObject({ sales: 150_000, distributorId: 'd1', scopeType: 'distributor' });
    expect(await stats(co, 'r_rep1')).toMatchObject({ sales: 150_000, scopeId: 'rep1' });
    expect((await stats(co, 'd_d1')).byDistributor).toBeUndefined();
  });

  it('adds up several invoices', async () => {
    const co = companyId();
    await Promise.all([
      applyInvoiceStats(co, 'a', sale),
      applyInvoiceStats(co, 'b', { ...sale, total: 50_000, lines: [] }),
      applyInvoiceStats(co, 'c', { ...sale, type: 'return', total: 10_000, lines: [] }),
    ]);
    expect(await stats(co, 'company')).toMatchObject({ sales: 200_000, salesCount: 2, returns: 10_000, returnsCount: 1 });
  });

  it('takes a cancelled bill back out, once', async () => {
    const co = companyId();
    const bill = { type: 'distributor_sale', distributorId: 'd1', totals: { total: 400_000 }, issueDate: DAY };
    await applyInvoiceStats(co, 'DB-1', bill);
    expect((await reverseInvoiceStats(co, 'DB-1')).status).toBe('reversed');
    expect((await reverseInvoiceStats(co, 'DB-1')).status).toBe('duplicate');
    expect(await stats(co, 'company')).toMatchObject({ billed: 0, billedCount: 0 });
  });

  it('reports a reversal that has nothing to take back as missing', async () => {
    expect((await reverseInvoiceStats(companyId(), 'none')).status).toBe('missing');
  });
});

describe('payment stats', () => {
  const payment = {
    type: 'customer', partyId: 'c1', distributorId: 'd1', repId: 'rep1',
    amount: 80_000, method: 'cash', status: 'received', date: DAY,
  };

  it('counts a collection once and takes it back when the payment bounces', async () => {
    const co = companyId();
    expect((await applyPaymentStats(co, 'p1', payment)).status).toBe('applied');
    expect((await applyPaymentStats(co, 'p1', payment)).status).toBe('duplicate');
    expect(await stats(co, 'company')).toMatchObject({ collections: 80_000, collectionsCash: 80_000 });

    expect((await reversePaymentStats(co, 'p1')).status).toBe('reversed');
    expect((await reversePaymentStats(co, 'p1')).status).toBe('duplicate');
    expect(await stats(co, 'company')).toMatchObject({ collections: 0, collectionsCount: 0 });
    expect(await stats(co, 'r_rep1')).toMatchObject({ collections: 0 });
  });

  it('leaves a marker for a payment it does not count, so its reversal is a no-op', async () => {
    const co = companyId();
    expect((await applyPaymentStats(co, 'bad', { ...payment, amount: 0 })).status).toBe('ignored');
    expect((await reversePaymentStats(co, 'bad')).status).toBe('reversed');
  });
});

describe('attendance, sms and balances', () => {
  it('counts a rep once a day however many check-ins', async () => {
    const co = companyId();
    const checkIn = { repId: 'rep1', distributorId: 'd1', date: DAY };
    expect((await applyAttendanceStats(co, checkIn)).status).toBe('applied');
    expect((await applyAttendanceStats(co, checkIn)).status).toBe('duplicate');
    expect((await applyAttendanceStats(co, { ...checkIn, repId: 'rep2' })).status).toBe('applied');
    const company = await stats(co, 'company');
    expect(company.attendance).toBe(2);
    expect(company.byRep).toEqual({ rep1: { attendance: 1 }, rep2: { attendance: 1 } });
  });

  it('counts each sms milestone once as the message moves on', async () => {
    const co = companyId();
    const base = { distributorId: 'd1', parts: 2, cost: 0, createdAt: new Date('2026-12-10T05:00:00Z') };
    await applySmsStats(co, 's1', { ...base, status: 'queued' });
    await applySmsStats(co, 's1', { ...base, status: 'queued' });
    await applySmsStats(co, 's1', { ...base, status: 'sent', cost: 116 });
    await applySmsStats(co, 's1', { ...base, status: 'delivered', cost: 116 });
    await applySmsStats(co, 's1', { ...base, status: 'delivered', cost: 116 });
    expect(await stats(co, 'company')).toMatchObject({
      smsMessages: 1, smsParts: 2, smsSent: 1, smsCost: 116, smsDelivered: 1,
    });
  });

  it('keeps running balance totals, once per event', async () => {
    const co = companyId();
    await applyBalanceChanges(co, 'evt-1', [{ distributorId: 'd1', shop: 5_000, distributor: 0 }]);
    await applyBalanceChanges(co, 'evt-1', [{ distributorId: 'd1', shop: 5_000, distributor: 0 }]);
    await applyBalanceChanges(co, 'evt-2', [{ distributorId: 'd1', shop: -2_000, distributor: 7_000 }]);
    const company = (await db.doc(`companies/${co}/statsTotals/company`).get()).data();
    const d1 = (await db.doc(`companies/${co}/statsTotals/d_d1`).get()).data();
    expect(company).toMatchObject({ shopReceivable: 3_000, distributorReceivable: 7_000 });
    expect(d1).toMatchObject({ shopReceivable: 3_000, distributorReceivable: 7_000, distributorId: 'd1' });
  });
});

describe('market return stats', () => {
  const ret = {
    distributorId: 'd1',
    repId: 'rep1',
    date: DAY,
    totalAtPrice: 42_500,
    totalAtCost: 30_000,
  };

  it('counts a market return once at price', async () => {
    const co = companyId();
    expect((await applyMarketReturnStats(co, 'MR-1', ret)).status).toBe('applied');
    expect((await applyMarketReturnStats(co, 'MR-1', ret)).status).toBe('duplicate');
    expect(await stats(co, 'company')).toMatchObject({ marketReturnValue: 42_500, marketReturnCount: 1 });
    expect(await stats(co, 'd_d1')).toMatchObject({ marketReturnValue: 42_500 });
  });

  it('back-fills old days once and leaves counted ones alone', async () => {
    const co = companyId();
    await db.doc(`companies/${co}/marketReturns/MR-1`).set(ret);
    await db.doc(`companies/${co}/marketReturns/MR-2`).set({ ...ret, totalAtPrice: 10_000 });
    await applyMarketReturnStats(co, 'MR-1', ret);
    const first = await rebuildMarketReturnStats(co);
    expect(first).toMatchObject({ scanned: 2, applied: 1, duplicate: 1 });
    const second = await rebuildMarketReturnStats(co);
    expect(second).toMatchObject({ applied: 0, duplicate: 2 });
    expect(await stats(co, 'company')).toMatchObject({ marketReturnValue: 52_500, marketReturnCount: 2 });
  });
});
