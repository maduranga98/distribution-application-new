import { describe, expect, it } from 'vitest';
import { add, centsToDecimal, formatLkr, percentOf, toCents, vat } from './money';

describe('toCents', () => {
  it('parses whole and decimal amounts', () => {
    expect(toCents('0')).toBe(0);
    expect(toCents('12')).toBe(1200);
    expect(toCents('12.5')).toBe(1250);
    expect(toCents('12.34')).toBe(1234);
    expect(toCents('.5')).toBe(50);
    expect(toCents('5.')).toBe(500);
  });

  it('ignores thousands separators and whitespace', () => {
    expect(toCents(' 1,234,567.89 ')).toBe(123456789);
  });

  it('handles signs', () => {
    expect(toCents('-5.5')).toBe(-550);
    expect(toCents('+5.5')).toBe(550);
  });

  it('rounds half up on the third decimal', () => {
    expect(toCents('10.004')).toBe(1000);
    expect(toCents('10.005')).toBe(1001);
    expect(toCents('10.994')).toBe(1099);
    expect(toCents('10.995')).toBe(1100);
    expect(toCents('0.999')).toBe(100);
    expect(toCents('-10.005')).toBe(-1001);
  });

  it('is exact where binary floats are not', () => {
    expect(toCents('1.15')).toBe(115);
    expect(toCents('0.07')).toBe(7);
    expect(toCents('19.99')).toBe(1999);
  });

  it('rejects invalid input', () => {
    for (const bad of ['', '.', '-', 'abc', '1.2.3', '1e5', '--1', '1 2']) {
      expect(() => toCents(bad)).toThrow(RangeError);
    }
  });
});

describe('formatLkr', () => {
  it('formats with grouping and two decimals', () => {
    expect(formatLkr(0)).toBe('Rs. 0.00');
    expect(formatLkr(5)).toBe('Rs. 0.05');
    expect(formatLkr(100)).toBe('Rs. 1.00');
    expect(formatLkr(123456)).toBe('Rs. 1,234.56');
    expect(formatLkr(100000000)).toBe('Rs. 1,000,000.00');
  });

  it('formats negatives', () => {
    expect(formatLkr(-550)).toBe('-Rs. 5.50');
  });

  it('rejects non-integer cents', () => {
    expect(() => formatLkr(10.5)).toThrow(RangeError);
  });
});

describe('centsToDecimal', () => {
  it('returns a plain decimal string', () => {
    expect(centsToDecimal(0)).toBe('0.00');
    expect(centsToDecimal(123456)).toBe('1234.56');
    expect(centsToDecimal(-5)).toBe('-0.05');
  });

  it('can group thousands', () => {
    expect(centsToDecimal(123456789, true)).toBe('1,234,567.89');
  });

  it('round-trips with toCents', () => {
    for (const cents of [0, 1, 99, 100, 123456, -250]) {
      expect(toCents(centsToDecimal(cents))).toBe(cents);
    }
  });
});

describe('add', () => {
  it('sums cents', () => {
    expect(add()).toBe(0);
    expect(add(10, 20, 30)).toBe(60);
    expect(add(1005, -5)).toBe(1000);
  });

  it('rejects fractional cents', () => {
    expect(() => add(1, 0.5)).toThrow(RangeError);
  });
});

describe('percentOf', () => {
  it('computes basis points of an amount', () => {
    expect(percentOf(10000, 1000)).toBe(1000); // 10%
    expect(percentOf(10000, 0)).toBe(0);
    expect(percentOf(10000, 10000)).toBe(10000);
    expect(percentOf(10000, 750)).toBe(750); // 7.5%
  });

  it('rounds half up on cents', () => {
    expect(percentOf(1005, 1000)).toBe(101); // 100.5
    expect(percentOf(1004, 1000)).toBe(100); // 100.4
    expect(percentOf(1006, 1000)).toBe(101); // 100.6
    expect(percentOf(5, 1000)).toBe(1); // 0.5
    expect(percentOf(4, 1000)).toBe(0); // 0.4
    expect(percentOf(999, 1225)).toBe(122); // 122.3775
  });

  it('rounds negative amounts symmetrically', () => {
    expect(percentOf(-1005, 1000)).toBe(-101);
  });

  it('rejects fractional basis points', () => {
    expect(() => percentOf(100, 12.5)).toThrow(RangeError);
  });
});

describe('vat', () => {
  it('applies a whole-percent rate', () => {
    expect(vat(10000, 18)).toBe(1800);
    expect(vat(0, 18)).toBe(0);
    expect(vat(10000, 0)).toBe(0);
  });

  it('rounds half up on cents', () => {
    expect(vat(2500, 18)).toBe(450); // 450.0
    expect(vat(1003, 18)).toBe(181); // 180.54
    expect(vat(1002, 18)).toBe(180); // 180.36
    expect(vat(25, 18)).toBe(5); // 4.5
    expect(vat(24, 18)).toBe(4); // 4.32
    expect(vat(1, 50)).toBe(1); // 0.5
  });

  it('rounds negative subtotals symmetrically', () => {
    expect(vat(-25, 18)).toBe(-5);
  });

  it('rejects fractional rates', () => {
    expect(() => vat(1000, 17.5)).toThrow(RangeError);
  });
});
