import { describe, expect, it } from 'vitest';
import {
  addDays,
  buildDemoPlan,
  DEMO_CUSTOMER_COUNT,
  DEMO_DISTRIBUTOR_COUNT,
  DEMO_PRODUCT_COUNT,
  outstandingOf,
  rng,
} from './plan';

const TODAY = '2026-12-12';

describe('buildDemoPlan', () => {
  const plan = buildDemoPlan(TODAY);

  it('has 3 distributors, 60 products and 300 customers', () => {
    expect(plan.distributors).toHaveLength(DEMO_DISTRIBUTOR_COUNT);
    expect(plan.products).toHaveLength(DEMO_PRODUCT_COUNT);
    expect(plan.customers).toHaveLength(DEMO_CUSTOMER_COUNT);
  });

  it('is the same every time for the same seed and differs for another', () => {
    expect(buildDemoPlan(TODAY)).toEqual(plan);
    expect(buildDemoPlan(TODAY, 7)).not.toEqual(plan);
  });

  it('uses unique codes and gives every distributor 100 customers', () => {
    expect(new Set(plan.products.map((p) => p.code)).size).toBe(60);
    expect(new Set(plan.customers.map((c) => c.code)).size).toBe(300);
    for (const distributor of plan.distributors) {
      expect(plan.customers.filter((c) => c.distributorKey === distributor.key)).toHaveLength(100);
    }
  });

  it('keeps every amount an integer number of cents', () => {
    for (const product of plan.products) {
      for (const value of [
        product.cost,
        product.companyPrice,
        product.distributorPrice,
        product.mrp,
      ]) {
        expect(Number.isSafeInteger(value)).toBe(true);
      }
      expect(product.cost).toBeLessThan(product.companyPrice);
    }
    for (const order of plan.orders) {
      expect(Number.isSafeInteger(order.billTotal)).toBe(true);
      for (const payment of order.payments) expect(Number.isSafeInteger(payment.amount)).toBe(true);
    }
  });

  it('spans a month of orders with bills dated before today and never in the future', () => {
    const received = plan.orders.filter((order) => order.state === 'received');
    expect(received.length).toBeGreaterThanOrEqual(30);
    for (const order of received) {
      expect(order.placedOn >= addDays(TODAY, -30)).toBe(true);
      expect(order.receivedOn !== null && order.receivedOn <= TODAY).toBe(true);
      for (const payment of order.payments) expect(payment.date <= TODAY).toBe(true);
    }
    expect(plan.orders.filter((order) => order.state === 'placed')).toHaveLength(3);
  });

  it('never pays more than a bill is worth', () => {
    for (const order of plan.orders) expect(outstandingOf(order)).toBeGreaterThanOrEqual(0);
  });

  it('mixes paid, part paid and unpaid bills', () => {
    const received = plan.orders.filter((order) => order.state === 'received');
    expect(received.some((order) => outstandingOf(order) === 0)).toBe(true);
    expect(received.some((order) => outstandingOf(order) > 0 && order.payments.length > 0)).toBe(
      true,
    );
    expect(received.some((order) => order.payments.length === 0)).toBe(true);
  });

  it('numbers orders in date order', () => {
    const dates = plan.orders.map((order) => order.placedOn);
    expect([...dates].sort()).toEqual(dates);
    expect(plan.orders.map((order) => order.seq)).toEqual(plan.orders.map((_, index) => index + 1));
  });

  it('stocks the store for the whole month of demand', () => {
    const demand = new Map<string, number>();
    for (const order of plan.orders) {
      for (const line of order.lines)
        demand.set(line.productKey, (demand.get(line.productKey) ?? 0) + line.qty);
    }
    for (const product of plan.products) {
      expect(plan.openingStock[product.key] ?? 0).toBeGreaterThan(demand.get(product.key) ?? 0);
    }
  });
});

describe('helpers', () => {
  it('rng is deterministic and between 0 and 1', () => {
    const a = rng(1);
    const b = rng(1);
    for (let i = 0; i < 20; i += 1) {
      const value = a();
      expect(value).toBe(b());
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('addDays crosses month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});
