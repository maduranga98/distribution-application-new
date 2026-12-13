import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysBetween,
  dueDateOf,
  planCreditRisk,
  type OpenPromise,
  type RiskCustomer,
  type RiskInvoice,
} from './creditRiskPlan';

const TODAY = '2026-12-13';

function customer(over: Partial<RiskCustomer> = {}): RiskCustomer {
  return {
    id: 'c1',
    name: 'Shop One',
    distributorId: 'd1',
    balance: 50000,
    creditLimit: 0,
    creditDays: 14,
    creditHold: false,
    active: true,
    ...over,
  };
}

function invoice(over: Partial<RiskInvoice> = {}): RiskInvoice {
  return { customerId: 'c1', date: '2026-11-01', dueDate: '', due: 50000, ...over };
}

function plan(
  customers: RiskCustomer[],
  invoices: RiskInvoice[] = [],
  promises: OpenPromise[] = [],
  graceDays = 0,
) {
  return planCreditRisk({ today: TODAY, graceDays, customers, invoices, promises });
}

describe('date helpers', () => {
  it('counts and adds whole days', () => {
    expect(daysBetween('2026-12-01', TODAY)).toBe(12);
    expect(daysBetween(TODAY, '2026-12-01')).toBe(-12);
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });

  it('uses the invoice due date, or the issue date plus the shop credit days', () => {
    expect(dueDateOf(invoice({ dueDate: '2026-12-01' }), 14)).toBe('2026-12-01');
    expect(dueDateOf(invoice({ date: '2026-11-01' }), 14)).toBe('2026-11-15');
  });
});

describe('planCreditRisk suggestions', () => {
  it('flags a shop over its credit limit', () => {
    const result = plan([customer({ creditLimit: 40000 })]);
    expect(result.notifications).toHaveLength(1);
    expect(result.notifications[0]).toMatchObject({
      id: 'credit_risk_d1_2026-12-13',
      distributorId: 'd1',
      count: 1,
      overLimit: 1,
      overdue: 0,
    });
    expect(result.notifications[0]?.customers[0]?.reasons).toEqual(['over_limit']);
  });

  it('does not flag a balance exactly at the limit, or a shop with no limit', () => {
    expect(plan([customer({ creditLimit: 50000 })]).notifications).toEqual([]);
    expect(plan([customer({ creditLimit: 0 })]).notifications).toEqual([]);
  });

  it('flags an invoice older than the credit days', () => {
    const result = plan([customer()], [invoice({ date: '2026-11-01' })]);
    const entry = result.notifications[0]?.customers[0];
    expect(entry?.reasons).toEqual(['overdue']);
    expect(entry?.overdueDays).toBe(28);
  });

  it('adds the grace days before an invoice counts as overdue', () => {
    // Due 2026-11-15, so 28 days late today.
    const invoices = [invoice({ date: '2026-11-01' })];
    expect(plan([customer()], invoices, [], 28).notifications).toEqual([]);
    expect(plan([customer()], invoices, [], 27).notifications).toHaveLength(1);
  });

  it('leaves out shops on hold, inactive shops and shops that owe nothing', () => {
    const risky = { creditLimit: 10 };
    expect(plan([customer({ ...risky, creditHold: true })]).notifications).toEqual([]);
    expect(plan([customer({ ...risky, active: false })]).notifications).toEqual([]);
    expect(plan([customer({ ...risky, balance: 0 })]).notifications).toEqual([]);
    expect(plan([customer({ ...risky, balance: -500 })]).notifications).toEqual([]);
  });

  it('ignores invoices with nothing left to pay', () => {
    expect(plan([customer()], [invoice({ due: 0 })]).notifications).toEqual([]);
  });

  it('groups by distributor, worst shop first, and caps the list', () => {
    const shops = [
      customer({ id: 'a', name: 'A', creditLimit: 100, balance: 500 }),
      customer({ id: 'b', name: 'B', creditLimit: 100, balance: 900 }),
      customer({ id: 'c', name: 'C', distributorId: 'd2', creditLimit: 100, balance: 300 }),
    ];
    const result = plan(shops);
    expect(result.notifications.map((n) => n.distributorId)).toEqual(['d1', 'd2']);
    expect(result.notifications[0]?.customers.map((c) => c.customerId)).toEqual(['b', 'a']);

    const many = Array.from({ length: 30 }, (_, i) =>
      customer({ id: `s${String(i).padStart(2, '0')}`, creditLimit: 1, balance: 100 + i }),
    );
    const capped = plan(many).notifications[0];
    expect(capped?.count).toBe(30);
    expect(capped?.customers).toHaveLength(20);
  });

  it('never returns a hold: the plan has no hold field', () => {
    const result = plan([customer({ creditLimit: 1 })]);
    expect(Object.keys(result).sort()).toEqual(['brokenPromiseIds', 'notifications']);
  });
});

describe('planCreditRisk promises', () => {
  const promise = (over: Partial<OpenPromise> = {}): OpenPromise => ({
    id: 'p1',
    customerId: 'c1',
    distributorId: 'd1',
    promisedDate: '2026-12-10',
    balanceAtPromise: 50000,
    ...over,
  });

  it('breaks a promise whose date passed with the balance not reduced', () => {
    expect(plan([customer()], [], [promise()]).brokenPromiseIds).toEqual(['p1']);
    expect(plan([customer({ balance: 60000 })], [], [promise()]).brokenPromiseIds).toEqual(['p1']);
  });

  it('keeps a promise when the balance went down', () => {
    expect(plan([customer({ balance: 20000 })], [], [promise()]).brokenPromiseIds).toEqual([]);
  });

  it('keeps a promise that is not yet due, including one due today', () => {
    expect(plan([customer()], [], [promise({ promisedDate: TODAY })]).brokenPromiseIds).toEqual([]);
    expect(
      plan([customer()], [], [promise({ promisedDate: '2026-12-20' })]).brokenPromiseIds,
    ).toEqual([]);
  });

  it('leaves a promise with no date or an unknown shop alone', () => {
    expect(plan([customer()], [], [promise({ promisedDate: '' })]).brokenPromiseIds).toEqual([]);
    expect(plan([customer()], [], [promise({ customerId: 'zz' })]).brokenPromiseIds).toEqual([]);
  });

  it('still breaks a promise of a shop that is on hold', () => {
    expect(plan([customer({ creditHold: true })], [], [promise()]).brokenPromiseIds).toEqual([
      'p1',
    ]);
  });
});
