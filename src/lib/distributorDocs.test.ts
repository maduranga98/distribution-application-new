import { describe, expect, it } from 'vitest';
import {
  humanizeStatus,
  parseBill,
  parseCustomer,
  parseOrder,
  parsePayment,
} from './distributorDocs';

describe('distributor document readers', () => {
  it('reads an order, falling back to the id as its number', () => {
    expect(parseOrder('o1', { status: 'pending', total: 12_500 })).toMatchObject({
      id: 'o1',
      number: 'o1',
      status: 'pending',
      total: 12_500,
      createdAt: null,
    });
    expect(parseOrder('o2', { number: 'ORD-000123' }).number).toBe('ORD-000123');
  });

  it('reads Firestore timestamps', () => {
    const when = new Date('2026-12-01T10:00:00Z');
    expect(parseBill('b1', { createdAt: { toDate: () => when } }).createdAt).toEqual(when);
  });

  it('ignores floats and wrong types in money fields', () => {
    expect(parseBill('b1', { totals: { total: 10.5 } }).total).toBe(0);
    expect(parseBill('b2', { totals: { total: 5_000 } }).total).toBe(5_000);
    expect(parsePayment('p1', { amount: '500' }).amount).toBe(0);
    expect(parsePayment('p2', { amount: 500, method: 'cash' })).toMatchObject({
      amount: 500,
      method: 'cash',
    });
  });

  it('reads a customer and treats a missing active flag as active', () => {
    expect(parseCustomer('c1', { name: 'Shop', balance: -200 })).toMatchObject({
      name: 'Shop',
      balance: -200,
      active: true,
    });
    expect(parseCustomer('c2', null).name).toBe('');
  });

  it('humanises status codes', () => {
    expect(humanizeStatus('pending_approval')).toBe('Pending approval');
    expect(humanizeStatus('')).toBe('');
  });
});
