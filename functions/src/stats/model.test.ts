import { describe, expect, it } from 'vitest';
import {
  attendanceMarkerId,
  customerBalanceChanges,
  distributorBalanceChanges,
  emptyDelta,
  addEntry,
  addTotal,
  isCancelledStatus,
  negateDelta,
  planAttendanceStats,
  marketReturnMarkerId,
  planInvoiceStats,
  planMarketReturnStats,
  planShopVisitStats,
  shopVisitMarkerId,
  planMovementStats,
  planPaymentStats,
  planSmsStats,
  previousDay,
  readDelta,
  scopesOf,
  smsMilestonesFor,
  statsDocId,
  toWrite,
  totalsDocId,
  type StatsPlan,
} from './model';

const NOW = new Date('2026-12-11T10:00:00Z');
const inc = (amount: number) => ({ inc: amount });

function planOf(result: ReturnType<typeof planInvoiceStats>): StatsPlan {
  if (!result.ok) throw new Error(`not planned: ${result.reason}`);
  return result.plan;
}

describe('planInvoiceStats', () => {
  const sale = {
    type: 'sale',
    distributorId: 'd1',
    repId: 'rep1',
    routeId: 'r9',
    total: 150_000,
    paymentType: 'credit',
    issueDate: '2026-12-10',
    lines: [
      { productId: 'p1', qty: 10, lineTotal: 100_000 },
      { productId: 'p2', qty: 5, unitPrice: 10_000, lineDiscount: 0 },
      { productId: 'p1', qty: 2, lineTotal: 20_000 },
    ],
  };

  it('counts a credit sale in totals, entities and products', () => {
    const plan = planOf(planInvoiceStats(sale, NOW));
    expect(plan.date).toBe('2026-12-10');
    expect(plan.delta.totals).toEqual({ sales: 150_000, salesCount: 1, creditSales: 150_000 });
    expect(plan.delta.maps.byDistributor.d1).toEqual({
      sales: 150_000,
      salesCount: 1,
      creditSales: 150_000,
    });
    expect(plan.delta.maps.byRep.rep1?.sales).toBe(150_000);
    expect(plan.delta.maps.byRoute.r9?.salesCount).toBe(1);
    expect(plan.delta.maps.byProduct.p1).toEqual({ qty: 12, sales: 120_000 });
    expect(plan.delta.maps.byProduct.p2).toEqual({ qty: 5, sales: 50_000 });
  });

  it('counts a fully paid invoice as cash when no payment type is given', () => {
    const plan = planOf(planInvoiceStats({ ...sale, paymentType: undefined, paidAmount: 150_000 }, NOW));
    expect(plan.delta.totals.cashSales).toBe(150_000);
    expect(plan.delta.totals.creditSales).toBeUndefined();
  });

  it('counts a return separately from sales', () => {
    const plan = planOf(
      planInvoiceStats({ type: 'return', distributorId: 'd1', createdBy: 'rep1', total: 5_000, lines: [{ productId: 'p1', qty: 1, lineTotal: 5_000 }] }, NOW),
    );
    expect(plan.delta.totals).toEqual({ returns: 5_000, returnsCount: 1 });
    expect(plan.delta.maps.byProduct.p1).toEqual({ returnQty: 1, returns: 5_000 });
    expect(plan.repId).toBe('rep1');
  });

  it('counts a bill with returns as its items sold and the goods given back', () => {
    const result = planInvoiceStats(
      {
        type: 'sale',
        distributorId: 'd1',
        createdBy: 'rep1',
        total: 8_000,
        itemsTotal: 10_000,
        returnTotal: 2_000,
        paymentType: 'cash',
        lines: [{ productId: 'p1', qty: 2, lineTotal: 10_000 }],
        returnLines: [{ productId: 'p1', qty: 1, lineTotal: 2_000 }],
      },
      NOW,
    );
    expect(result.ok && result.plan.delta.totals).toMatchObject({
      sales: 10_000,
      cashSales: 10_000,
      returns: 2_000,
    });
    expect(result.ok && result.plan.delta.maps.byProduct.p1).toEqual({
      qty: 2,
      sales: 10_000,
      returnQty: 1,
      returns: 2_000,
    });
  });

  it('counts a company bill as billed, nothing else', () => {
    const plan = planOf(
      planInvoiceStats({ type: 'distributor_sale', distributorId: 'd2', totals: { total: 900_000 } }, NOW),
    );
    expect(plan.delta.totals).toEqual({ billed: 900_000, billedCount: 1 });
    expect(plan.delta.maps.byDistributor.d2).toEqual({ billed: 900_000, billedCount: 1 });
    expect(plan.repId).toBe('');
  });

  it('falls back to today when the invoice has no date', () => {
    expect(planOf(planInvoiceStats({ type: 'sale', distributorId: 'd1', total: 1 }, NOW)).date).toBe('2026-12-11');
  });

  it('refuses other types, missing distributors and bad totals', () => {
    expect(planInvoiceStats({ type: 'quote', distributorId: 'd1', total: 1 }, NOW)).toEqual({ ok: false, reason: 'not_counted' });
    expect(planInvoiceStats({ type: 'sale', total: 1 }, NOW)).toEqual({ ok: false, reason: 'invalid_distributor' });
    expect(planInvoiceStats({ type: 'sale', distributorId: 'd1', total: 1.5 }, NOW)).toEqual({ ok: false, reason: 'invalid_total' });
    expect(planInvoiceStats({ type: 'sale', distributorId: 'd1', total: -1 }, NOW)).toEqual({ ok: false, reason: 'invalid_total' });
  });

  it('skips invalid lines but keeps the invoice totals', () => {
    const plan = planOf(
      planInvoiceStats({ type: 'sale', distributorId: 'd1', total: 100, lines: [{ productId: '', qty: 1 }, { productId: 'p1', qty: 0 }, 'x'] }, NOW),
    );
    expect(plan.delta.totals.sales).toBe(100);
    expect(plan.delta.maps.byProduct).toEqual({});
  });
});

describe('planPaymentStats', () => {
  const base = { type: 'customer', partyId: 'c1', distributorId: 'd1', repId: 'rep1', amount: 25_000, method: 'cheque', status: 'received' };

  it('counts a shop payment as a collection by method', () => {
    const result = planPaymentStats(base, NOW);
    if (!result.ok) throw new Error(result.reason);
    expect(result.plan.delta.totals).toEqual({ collections: 25_000, collectionsCount: 1, collectionsCheque: 25_000 });
    expect(result.plan.delta.maps.byRep.rep1?.collections).toBe(25_000);
    expect(result.plan.delta.maps.byDistributor.d1?.collectionsCount).toBe(1);
  });

  it('counts a distributor payment apart from collections', () => {
    const result = planPaymentStats({ type: 'distributor', partyId: 'd1', distributorId: 'd1', amount: 90_000, method: 'bank_transfer', status: 'received' }, NOW);
    if (!result.ok) throw new Error(result.reason);
    expect(result.plan.delta.totals).toEqual({ distributorPayments: 90_000 });
  });

  it('ignores payments that are bounced, cancelled or malformed', () => {
    expect(planPaymentStats({ ...base, status: 'bounced' }, NOW)).toEqual({ ok: false, reason: 'not_effective' });
    expect(planPaymentStats({ ...base, amount: 0 }, NOW).ok).toBe(false);
    expect(planPaymentStats(undefined, NOW).ok).toBe(false);
  });
});

describe('planAttendanceStats, planSmsStats, planMovementStats', () => {
  it('counts one attendance day for the rep and distributor', () => {
    const result = planAttendanceStats({ repId: 'rep1', distributorId: 'd1', date: '2026-12-09' }, NOW);
    if (!result.ok) throw new Error(result.reason);
    expect(result.plan.date).toBe('2026-12-09');
    expect(result.plan.delta.totals).toEqual({ attendance: 1 });
    expect(result.plan.delta.maps.byRep.rep1).toEqual({ attendance: 1 });
    expect(attendanceMarkerId('2026-12-09', 'rep1')).toBe('att_2026-12-09_rep1');
    expect(planAttendanceStats({ distributorId: 'd1' }, NOW).ok).toBe(false);
  });

  it('maps the sms status to the milestones reached', () => {
    expect(smsMilestonesFor('queued')).toEqual(['created']);
    expect(smsMilestonesFor('delivered')).toEqual(['created', 'sent', 'delivered']);
    expect(smsMilestonesFor('failed')).toEqual(['created', 'failed']);
    expect(smsMilestonesFor('weird')).toEqual([]);
  });

  it('counts only the milestones it is given', () => {
    const result = planSmsStats({ distributorId: 'd1', parts: 2, cost: 116 }, ['sent'], NOW);
    if (!result.ok) throw new Error(result.reason);
    expect(result.plan.delta.totals).toEqual({ smsSent: 1, smsCost: 116 });
    const created = planSmsStats({ distributorId: 'd1', parts: 2 }, ['created'], NOW);
    if (!created.ok) throw new Error(created.reason);
    expect(created.plan.delta.totals).toEqual({ smsMessages: 1, smsParts: 2 });
  });

  it('counts a movement by type', () => {
    const result = planMovementStats({ type: 'grn_in', qty: 40, distributorId: 'd1' }, NOW);
    if (!result.ok) throw new Error(result.reason);
    expect(result.plan.delta.maps.byMovement.grn_in).toEqual({ moves: 1, qty: 40 });
    expect(planMovementStats({ type: 'teleport', qty: 1 }, NOW).ok).toBe(false);
    expect(planMovementStats({ type: 'sale', qty: 0 }, NOW).ok).toBe(false);
  });
});

describe('deltas', () => {
  it('negates and round-trips through a marker', () => {
    const delta = emptyDelta();
    addTotal(delta, 'collections', 500);
    addEntry(delta, 'byRep', 'rep1', 'collections', 500);
    const back = negateDelta(delta);
    expect(back.totals.collections).toBe(-500);
    expect(back.maps.byRep.rep1?.collections).toBe(-500);
    expect(readDelta(JSON.parse(JSON.stringify(delta)))).toEqual(delta);
    expect(readDelta('junk')).toEqual(emptyDelta());
    expect(readDelta({ totals: { a: 1.5 }, maps: { byRep: { 'bad id!': { a: 1 } } } })).toEqual(emptyDelta());
  });

  it('ignores zero amounts and blank ids', () => {
    const delta = emptyDelta();
    addTotal(delta, 'sales', 0);
    addEntry(delta, 'byRep', '', 'sales', 5);
    expect(delta).toEqual(emptyDelta());
  });

  it('writes only the maps each kind of document carries', () => {
    const delta = emptyDelta();
    addTotal(delta, 'sales', 100);
    for (const map of ['byDistributor', 'byProduct', 'byRep', 'byRoute'] as const) {
      addEntry(delta, map, 'x', 'sales', 100);
    }
    const [company, distributor, rep] = scopesOf('d1', 'rep1');
    if (!company || !distributor || !rep) throw new Error('scopes');
    expect(Object.keys(toWrite(company, '2026-12-10', 'd1', delta, inc))).toEqual([
      'date', 'scope', 'scopeType', 'scopeId', 'distributorId', 'sales', 'byDistributor', 'byProduct', 'byRep', 'byRoute',
    ]);
    expect(Object.keys(toWrite(distributor, '2026-12-10', 'd1', delta, inc))).not.toContain('byDistributor');
    const repWrite = toWrite(rep, '2026-12-10', 'd1', delta, inc);
    expect(Object.keys(repWrite)).toContain('byProduct');
    expect(Object.keys(repWrite)).not.toContain('byRep');
    expect(repWrite.distributorId).toBe('d1');
    expect(toWrite(company, '2026-12-10', 'd1', delta, inc).distributorId).toBe('');
    expect(toWrite(company, '2026-12-10', 'd1', delta, inc).sales).toEqual({ inc: 100 });
  });

  it('names scopes and documents', () => {
    expect(scopesOf('d1', 'rep1').map((scope) => scope.key)).toEqual(['company', 'd_d1', 'r_rep1']);
    expect(scopesOf('', '').map((scope) => scope.key)).toEqual(['company']);
    expect(statsDocId('2026-12-10', 'd_d1')).toBe('2026-12-10_d_d1');
  });
});

describe('balances and dates', () => {
  it('turns a customer balance change into one change', () => {
    expect(customerBalanceChanges({ balance: 100, distributorId: 'd1' }, { balance: 350, distributorId: 'd1' })).toEqual([
      { distributorId: 'd1', shop: 250, distributor: 0 },
    ]);
    expect(customerBalanceChanges({ balance: 5, distributorId: 'd1' }, { balance: 5, distributorId: 'd1' })).toEqual([]);
    expect(customerBalanceChanges(undefined, { balance: 70, distributorId: 'd1' })).toEqual([
      { distributorId: 'd1', shop: 70, distributor: 0 },
    ]);
  });

  it('moves a balance between distributors', () => {
    expect(customerBalanceChanges({ balance: 100, distributorId: 'd1' }, { balance: 100, distributorId: 'd2' })).toEqual([
      { distributorId: 'd1', shop: -100, distributor: 0 },
      { distributorId: 'd2', shop: 100, distributor: 0 },
    ]);
  });

  it('turns a distributor balance change into one change', () => {
    expect(distributorBalanceChanges('d1', { balance: 0 }, { balance: 900 })).toEqual([
      { distributorId: 'd1', shop: 0, distributor: 900 },
    ]);
    expect(distributorBalanceChanges('bad id', { balance: 0 }, { balance: 900 })).toEqual([]);
    expect(totalsDocId('')).toBe('company');
    expect(totalsDocId('d1')).toBe('d_d1');
  });

  it('steps back a day across month and year ends', () => {
    expect(previousDay('2026-12-11')).toBe('2026-12-10');
    expect(previousDay('2026-03-01')).toBe('2026-02-28');
    expect(previousDay('2027-01-01')).toBe('2026-12-31');
    expect(() => previousDay('nope')).toThrow(RangeError);
  });

  it('recognises cancelled statuses', () => {
    expect(isCancelledStatus('cancelled')).toBe(true);
    expect(isCancelledStatus('Void')).toBe(true);
    expect(isCancelledStatus('paid')).toBe(false);
  });
});

describe('planMarketReturnStats', () => {
  const base = {
    distributorId: 'd1',
    repId: 'rep1',
    date: '2026-12-09',
    totalAtPrice: 42_500,
    totalAtCost: 30_000,
    lines: [{ qty: 5, unitPrice: 8_500 }],
  };

  it('counts the value at price on the day collected, for company, distributor and rep', () => {
    const result = planMarketReturnStats(base, NOW);
    if (!result.ok) throw new Error(result.reason);
    expect(result.plan.date).toBe('2026-12-09');
    expect(result.plan.delta.totals).toEqual({ marketReturnValue: 42_500, marketReturnCount: 1 });
    expect(result.plan.delta.maps.byRep.rep1).toEqual({ marketReturnValue: 42_500, marketReturnCount: 1 });
    expect(scopesOf(result.plan.distributorId, result.plan.repId).map((s) => s.key)).toEqual([
      'company',
      'd_d1',
      'r_rep1',
    ]);
  });

  it('is kept apart from rep sales returns', () => {
    const result = planMarketReturnStats(base, NOW);
    if (!result.ok) throw new Error(result.reason);
    expect(result.plan.delta.totals.returns).toBeUndefined();
  });

  it('falls back to the lines when totalAtPrice is missing', () => {
    const result = planMarketReturnStats({ ...base, totalAtPrice: undefined }, NOW);
    if (!result.ok) throw new Error(result.reason);
    expect(result.plan.delta.totals.marketReturnValue).toBe(42_500);
  });

  it('does not count a return without a distributor or without value', () => {
    expect(planMarketReturnStats({ ...base, distributorId: '' }, NOW)).toEqual({
      ok: false,
      reason: 'invalid_distributor',
    });
    expect(planMarketReturnStats({ ...base, totalAtPrice: 0, lines: [] }, NOW)).toEqual({
      ok: false,
      reason: 'no_value',
    });
  });

  it('uses a marker of its own so a retry counts it once', () => {
    expect(marketReturnMarkerId('MR-000012')).toBe('mret_MR-000012');
  });
});

describe('planShopVisitStats', () => {
  const sale = {
    type: 'sale',
    distributorId: 'd1',
    repId: 'rep1',
    customerId: 'c1',
    issueDate: '2026-12-10',
  };

  it('counts one visit for a rep, shop and day', () => {
    const result = planShopVisitStats(sale, NOW);
    if (!result.ok) throw new Error(result.reason);
    expect(result.plan.delta.totals).toEqual({ shopVisits: 1 });
    expect(result.plan.delta.maps.byRep.rep1).toEqual({ shopVisits: 1 });
    expect(shopVisitMarkerId('2026-12-10', 'rep1', 'c1')).toBe('vis_2026-12-10_rep1_c1');
  });

  it('ignores returns, bills and sales without a shop', () => {
    expect(planShopVisitStats({ ...sale, type: 'return' }, NOW).ok).toBe(false);
    expect(planShopVisitStats({ ...sale, customerId: '' }, NOW).ok).toBe(false);
    expect(planShopVisitStats({ ...sale, repId: '' }, NOW).ok).toBe(false);
  });
});
