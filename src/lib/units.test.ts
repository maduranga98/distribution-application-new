import { describe, expect, it } from 'vitest';
import {
  formatQuantity,
  formatQuantityWithTotal,
  fromCasesAndLoose,
  isBaseUnit,
  toCasesAndLoose,
} from './units';

describe('toCasesAndLoose', () => {
  it('splits a quantity into whole cases and loose units', () => {
    expect(toCasesAndLoose(53, 24)).toEqual({ cases: 2, loose: 5 });
    expect(toCasesAndLoose(48, 24)).toEqual({ cases: 2, loose: 0 });
    expect(toCasesAndLoose(23, 24)).toEqual({ cases: 0, loose: 23 });
    expect(toCasesAndLoose(0, 24)).toEqual({ cases: 0, loose: 0 });
  });

  it('treats a pack size of 1 as all loose', () => {
    expect(toCasesAndLoose(7, 1)).toEqual({ cases: 7, loose: 0 });
  });

  it('carries the sign on both parts for stock below zero, never as negative zero', () => {
    expect(toCasesAndLoose(-30, 24)).toEqual({ cases: -1, loose: -6 });
    const small = toCasesAndLoose(-5, 24);
    expect(Object.is(small.cases, 0)).toBe(true);
    expect(small.loose).toBe(-5);
    const exact = toCasesAndLoose(-48, 24);
    expect(exact).toEqual({ cases: -2, loose: 0 });
    expect(Object.is(exact.loose, 0)).toBe(true);
  });

  it('rejects fractions and bad pack sizes', () => {
    expect(() => toCasesAndLoose(1.5, 24)).toThrow(RangeError);
    expect(() => toCasesAndLoose(10, 0)).toThrow(RangeError);
    expect(() => toCasesAndLoose(10, 2.5)).toThrow(RangeError);
    expect(() => toCasesAndLoose(10, -1)).toThrow(RangeError);
  });
});

describe('fromCasesAndLoose', () => {
  it('joins cases and loose units into base units', () => {
    expect(fromCasesAndLoose(2, 5, 24)).toBe(53);
    expect(fromCasesAndLoose(0, 7, 24)).toBe(7);
    expect(fromCasesAndLoose(3, 0, 1)).toBe(3);
  });

  it('accepts more loose units than a case holds', () => {
    expect(fromCasesAndLoose(1, 30, 24)).toBe(54);
  });

  it('round-trips with toCasesAndLoose, including negatives', () => {
    for (const quantity of [0, 1, 23, 24, 25, 1000, -1, -24, -37]) {
      const { cases, loose } = toCasesAndLoose(quantity, 24);
      expect(fromCasesAndLoose(cases, loose, 24)).toBe(quantity);
    }
  });

  it('rejects fractions and overflow', () => {
    expect(() => fromCasesAndLoose(1.5, 0, 24)).toThrow(RangeError);
    expect(() => fromCasesAndLoose(0, 0.5, 24)).toThrow(RangeError);
    expect(() => fromCasesAndLoose(Number.MAX_SAFE_INTEGER, 0, 24)).toThrow(RangeError);
  });
});

describe('formatQuantity', () => {
  it('shows cases and loose units', () => {
    expect(formatQuantity(53, 24, 'pcs')).toBe('2 cases + 5 pcs');
    expect(formatQuantity(24, 24, 'pcs')).toBe('1 case');
    expect(formatQuantity(48, 24, 'pcs')).toBe('2 cases');
    expect(formatQuantity(5, 24, 'pcs')).toBe('5 pcs');
    expect(formatQuantity(0, 24, 'pcs')).toBe('0 pcs');
  });

  it('shows only base units when the pack size is 1', () => {
    expect(formatQuantity(9, 1, 'kg')).toBe('9 kg');
  });

  it('shows negative stock', () => {
    expect(formatQuantity(-30, 24, 'pcs')).toBe('-1 case + -6 pcs');
  });

  it('adds the base-unit total when there are cases', () => {
    expect(formatQuantityWithTotal(53, 24, 'pcs')).toBe('2 cases + 5 pcs (53 pcs)');
    expect(formatQuantityWithTotal(9, 1, 'pcs')).toBe('9 pcs');
  });
});

describe('isBaseUnit', () => {
  it('accepts only listed units', () => {
    expect(isBaseUnit('pcs')).toBe(true);
    expect(isBaseUnit('kg')).toBe(true);
    expect(isBaseUnit('furlong')).toBe(false);
    expect(isBaseUnit(3)).toBe(false);
  });
});
