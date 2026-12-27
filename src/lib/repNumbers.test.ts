import { describe, expect, it } from 'vitest';
import {
  EMPTY_POOL,
  addRange,
  invoiceNumber,
  parsePool,
  remainingNumbers,
  takeNumber,
} from './repNumbers';

describe('rep invoice numbers', () => {
  it('uses numbers in order across blocks and never repeats one', () => {
    let pool = addRange(addRange(EMPTY_POOL, { start: 301, end: 302 }), { start: 1, end: 2 });
    const used: number[] = [];
    for (let next = takeNumber(pool); next; next = takeNumber(pool)) {
      used.push(next.seq);
      pool = next.pool;
    }
    expect(used).toEqual([1, 2, 301, 302]);
    expect(remainingNumbers(pool)).toBe(0);
  });

  it('ignores a block it already holds or a broken one', () => {
    const pool = addRange(EMPTY_POOL, { start: 1, end: 300 });
    expect(addRange(pool, { start: 1, end: 300 })).toBe(pool);
    expect(addRange(pool, { start: 5, end: 4 })).toBe(pool);
    expect(parsePool('nonsense')).toEqual(EMPTY_POOL);
    expect(parsePool(JSON.stringify(pool))).toEqual(pool);
  });

  it('formats a number', () => {
    expect(invoiceNumber('INV', 'ABC', 123)).toBe('INV-ABC-000123');
  });
});
