import { describe, expect, it } from 'vitest';
import {
  isBelowReorder,
  parsePriceHistory,
  parseStockBalance,
  parseStockMovement,
  toChangeLines,
  totalStock,
} from './productHistory';

describe('price history', () => {
  const entry = parsePriceHistory('h1', {
    at: new Date('2026-12-01T10:00:00Z'),
    by: { uid: 'u1', name: 'Nimal', email: 'n@example.com', role: 'manager' },
    source: 'bulk',
    old: { companyPrice: 1000, mrp: 1200, cost: 700 },
    new: { companyPrice: 1100, mrp: 1200, cost: 700 },
  });

  it('reads who, when and the source', () => {
    expect(entry.byName).toBe('Nimal');
    expect(entry.source).toBe('bulk');
    expect(entry.at?.toISOString()).toBe('2026-12-01T10:00:00.000Z');
  });

  it('lists only the prices that changed', () => {
    const lines = toChangeLines([entry]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ field: 'companyPrice', from: 1000, to: 1100, who: 'Nimal' });
  });

  it('shows a first price and a removed override with an empty side', () => {
    const created = parsePriceHistory('h2', {
      old: {},
      new: { companyPrice: 500 },
      source: 'form',
    });
    expect(toChangeLines([created])[0]).toMatchObject({ from: null, to: 500 });
    const removed = parsePriceHistory('h3', {
      old: { companyPrice: 500 },
      new: {},
      productId: 'p1',
    });
    expect(toChangeLines([removed])[0]).toMatchObject({ from: 500, to: null, productId: 'p1' });
  });

  it('falls back to the email, and tolerates junk', () => {
    const noName = parsePriceHistory('h4', { by: { email: 'a@b.c' }, old: {}, new: { mrp: 1 } });
    expect(toChangeLines([noName])[0]?.who).toBe('a@b.c');
    const junk = parsePriceHistory('h5', { source: 'weird', old: 'x', new: null });
    expect(junk.source).toBe('');
    expect(toChangeLines([junk])).toEqual([]);
  });
});

describe('stock', () => {
  it('reads balances and movements', () => {
    expect(
      parseStockBalance('b1', {
        productId: 'p1',
        location: 'store_s1',
        locationType: 'store',
        locationId: 's1',
        qty: 53,
      }),
    ).toEqual({
      id: 'b1',
      productId: 'p1',
      location: 'store_s1',
      locationType: 'store',
      locationId: 's1',
      qty: 53,
    });
    const movement = parseStockMovement('m1', {
      type: 'sale',
      productId: 'p1',
      qty: 5,
      fromLocation: 'veh1',
      toLocation: 'cust_c1',
      refType: 'invoice',
      refId: 'i1',
      refNo: 'DB-000001',
    });
    expect(movement).toMatchObject({
      qty: 5,
      type: 'sale',
      fromLocation: 'veh1',
      toLocation: 'cust_c1',
      refNo: 'DB-000001',
    });
    expect(movement.createdAt).toBeNull();
  });

  it('treats a missing location as outside the system', () => {
    const movement = parseStockMovement('m2', { type: 'opening', qty: 3, toLocation: 'store_s1' });
    expect(movement.fromLocation).toBeNull();
    expect(movement.toLocation).toBe('store_s1');
  });

  it('works out the location of a balance stored without one', () => {
    expect(parseStockBalance('a', { locationType: 'store', locationId: 's1' }).location).toBe(
      'store_s1',
    );
    expect(parseStockBalance('b', { locationType: 'distributor', locationId: 'd1' }).location).toBe(
      'dist_d1',
    );
    expect(parseStockBalance('c', { locationType: 'vehicle', locationId: 'v1' }).location).toBe(
      'v1',
    );
  });

  it('adds up stock across locations', () => {
    const balances = [
      parseStockBalance('a', { qty: 10 }),
      parseStockBalance('b', { qty: -3 }),
      parseStockBalance('c', {}),
    ];
    expect(totalStock(balances)).toBe(7);
    expect(totalStock([])).toBe(0);
  });

  it('flags stock at or below a set reorder level', () => {
    expect(isBelowReorder(10, 10)).toBe(true);
    expect(isBelowReorder(11, 10)).toBe(false);
    expect(isBelowReorder(0, 0)).toBe(false);
  });
});
