import { describe, expect, it } from 'vitest';
import type { BillInputLine } from './calc';
import {
  decideCancel,
  planBill,
  readPlanDistributor,
  readPlanSettings,
  type PlanDistributor,
  type PlanInput,
} from './plan';

function line(overrides: Partial<BillInputLine> = {}): BillInputLine {
  return {
    productId: 'p1',
    code: 'P1',
    name: 'Product 1',
    qty: 10,
    unitPrice: 10_000,
    lineDiscount: 0,
    vatApplicable: true,
    ...overrides,
  };
}

const distributor: PlanDistributor = {
  name: 'Kandy Traders',
  active: true,
  balance: 0,
  creditLimit: 0,
  tradeDiscountPercent: 10,
  paymentTermsDays: 30,
};

function input(overrides: Partial<PlanInput> = {}): PlanInput {
  return {
    billNo: 'DB-000045',
    distributorId: 'd1',
    distributor,
    settings: { vatRate: 18, defaultPaymentTermsDays: 14, creditLimitMode: 'warn' },
    lines: [line()],
    order: { id: 'o1', no: 'ORD-000123' },
    note: '',
    today: '2026-01-31',
    role: 'owner',
    override: null,
    ...overrides,
  };
}

describe('planBill', () => {
  it('copies the distributor terms and the VAT rate onto the bill', () => {
    const plan = planBill(input());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.invoice).toMatchObject({
      type: 'distributor_sale',
      billNo: 'DB-000045',
      distributorId: 'd1',
      distributorName: 'Kandy Traders',
      orderId: 'o1',
      orderNo: 'ORD-000123',
      source: 'order',
      vatRate: 18,
      tradeDiscountPercent: 10,
      paymentTermsDays: 30,
      issueDate: '2026-01-31',
      dueDate: '2026-03-02',
      status: 'issued',
      paidAmount: 0,
      creditOverride: null,
    });
    // 100,000 less 10% = 90,000; VAT 18% = 16,200.
    expect(plan.invoice.totals).toEqual({
      subtotal: 100_000,
      tradeDiscount: 10_000,
      vatableAmount: 90_000,
      vat: 16_200,
      total: 106_200,
    });
    expect(plan.balanceAfter).toBe(106_200);
  });

  it('marks a manual bill by its missing order', () => {
    const plan = planBill(input({ order: null, note: 'Cash sale at the depot' }));
    expect(plan.ok && plan.invoice).toMatchObject({
      orderId: null,
      orderNo: '',
      source: 'manual',
      note: 'Cash sale at the depot',
    });
  });

  it('falls back to the company payment terms when the distributor has none', () => {
    const plan = planBill(input({ distributor: { ...distributor, paymentTermsDays: null } }));
    expect(plan.ok && plan.invoice.paymentTermsDays).toBe(14);
    expect(plan.ok && plan.invoice.dueDate).toBe('2026-02-14');
  });

  it('refuses an inactive distributor and an empty bill', () => {
    expect(planBill(input({ distributor: { ...distributor, active: false } }))).toMatchObject({
      ok: false,
      code: 'inactive_distributor',
    });
    expect(planBill(input({ lines: [] }))).toMatchObject({ ok: false, code: 'nothing_to_bill' });
    expect(planBill(input({ lines: [line({ qty: 0 })] }))).toMatchObject({
      ok: false,
      code: 'invalid_bill',
    });
  });
});

describe('planBill: credit control', () => {
  const limited: PlanDistributor = { ...distributor, creditLimit: 150_000, balance: 50_000 };

  it('allows a bill that keeps the balance within the limit', () => {
    // 50,000 + 106,200 = 156,200 is over; use a smaller line.
    const plan = planBill(input({ distributor: limited, lines: [line({ qty: 5 })] }));
    expect(plan.ok && plan.overridden).toBe(false);
  });

  it('stops a bill over the limit and says by how much', () => {
    const plan = planBill(input({ distributor: limited }));
    expect(plan).toMatchObject({
      ok: false,
      code: 'credit_limit_exceeded',
      details: {
        balance: 50_000,
        creditLimit: 150_000,
        billTotal: 106_200,
        overBy: 6_200,
        mode: 'warn',
        canOverride: true,
      },
    });
  });

  it('lets the owner go ahead with a reason and records the override', () => {
    const plan = planBill(input({ distributor: limited, override: { reason: 'Paid on Friday' } }));
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.overridden).toBe(true);
    expect(plan.invoice.creditOverride).toEqual({
      reason: 'Paid on Friday',
      balance: 50_000,
      creditLimit: 150_000,
      billTotal: 106_200,
      overBy: 6_200,
    });
    expect(plan.balanceAfter).toBe(156_200);
  });

  it('lets a manager go ahead in warn mode but not in block mode', () => {
    const override = { reason: 'Approved by phone' };
    expect(planBill(input({ distributor: limited, role: 'manager', override })).ok).toBe(true);
    const blocked = planBill(
      input({
        distributor: limited,
        role: 'manager',
        override,
        settings: { vatRate: 18, defaultPaymentTermsDays: 14, creditLimitMode: 'block' },
      }),
    );
    expect(blocked).toMatchObject({ ok: false, code: 'credit_override_forbidden' });
    const ask = planBill(
      input({
        distributor: limited,
        role: 'manager',
        settings: { vatRate: 18, defaultPaymentTermsDays: 14, creditLimitMode: 'block' },
      }),
    );
    expect(ask).toMatchObject({
      ok: false,
      code: 'credit_limit_exceeded',
      details: { canOverride: false, mode: 'block' },
    });
  });

  it('never records an override for a bill that is within the limit', () => {
    const plan = planBill(
      input({ distributor: limited, lines: [line({ qty: 2 })], override: { reason: 'Just in case' } }),
    );
    expect(plan.ok && plan.invoice.creditOverride).toBeNull();
    expect(plan.ok && plan.overridden).toBe(false);
  });

  it('ignores the limit when it is 0', () => {
    const plan = planBill(input({ distributor: { ...distributor, balance: 99_999_999 } }));
    expect(plan.ok).toBe(true);
  });
});

describe('decideCancel', () => {
  const base = { role: 'owner', type: 'distributor_sale', status: 'issued', paidAmount: 0, reason: 'Wrong prices' };

  it('lets the owner cancel an unpaid bill with a reason', () => {
    expect(decideCancel(base)).toEqual({ ok: true, alreadyCancelled: false });
  });

  it('is owner only', () => {
    expect(decideCancel({ ...base, role: 'manager' })).toMatchObject({ ok: false, code: 'forbidden' });
    expect(decideCancel({ ...base, role: 'distributor' })).toMatchObject({ code: 'forbidden' });
  });

  it('refuses a bill with anything paid against it', () => {
    expect(decideCancel({ ...base, status: 'part_paid', paidAmount: 100 })).toMatchObject({
      ok: false,
      code: 'has_payments',
    });
    expect(decideCancel({ ...base, status: 'paid', paidAmount: 5_000 })).toMatchObject({
      code: 'has_payments',
    });
    // A bill that still says "issued" but has money allocated is not safe to cancel either.
    expect(decideCancel({ ...base, paidAmount: 1 })).toMatchObject({ code: 'has_payments' });
  });

  it('needs a reason and a distributor bill', () => {
    expect(decideCancel({ ...base, reason: '   ' })).toMatchObject({ code: 'reason_required' });
    expect(decideCancel({ ...base, type: 'sale' })).toMatchObject({ code: 'not_a_bill' });
  });

  it('treats a repeat as already done', () => {
    expect(decideCancel({ ...base, status: 'cancelled', reason: '' })).toEqual({
      ok: true,
      alreadyCancelled: true,
    });
  });
});

describe('reading stored documents', () => {
  it('fills in defaults for missing or odd settings', () => {
    expect(readPlanSettings(undefined)).toEqual({
      vatRate: 18,
      defaultPaymentTermsDays: 30,
      creditLimitMode: 'warn',
    });
    expect(
      readPlanSettings({ vatRate: 15, defaultPaymentTermsDays: 7, creditLimitMode: 'block' }),
    ).toEqual({ vatRate: 15, defaultPaymentTermsDays: 7, creditLimitMode: 'block' });
    expect(readPlanSettings({ vatRate: 18.5, defaultPaymentTermsDays: 9999 })).toMatchObject({
      vatRate: 18,
      defaultPaymentTermsDays: 30,
    });
  });

  it('reads a distributor tolerantly', () => {
    expect(readPlanDistributor(undefined)).toMatchObject({
      active: true,
      balance: 0,
      creditLimit: 0,
      tradeDiscountPercent: 0,
      paymentTermsDays: null,
    });
    expect(
      readPlanDistributor({
        name: 'X',
        active: false,
        balance: 500,
        creditLimit: 900,
        tradeDiscountPercent: 5,
        paymentTermsDays: 0,
      }),
    ).toEqual({
      name: 'X',
      active: false,
      balance: 500,
      creditLimit: 900,
      tradeDiscountPercent: 5,
      paymentTermsDays: 0,
    });
    expect(readPlanDistributor({ tradeDiscountPercent: 150 }).tradeDiscountPercent).toBe(0);
  });
});
