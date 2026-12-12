import { describe, expect, it } from 'vitest';
import {
  addDays,
  endOfDayColombo,
  formatDate,
  formatDateTime,
  formatShortDate,
  isDateString,
  startOfDayColombo,
  startOfMonth,
  todayColombo,
  toColomboDate,
} from './dates';

describe('Colombo dates', () => {
  it('rolls over at local midnight, not UTC midnight', () => {
    // 18:29 UTC is 23:59 in Colombo; 18:30 UTC is 00:00 the next day.
    expect(toColomboDate('2026-12-10T18:29:00Z')).toBe('2026-12-10');
    expect(toColomboDate('2026-12-10T18:30:00Z')).toBe('2026-12-11');
    expect(todayColombo(new Date('2026-12-31T19:00:00Z'))).toBe('2027-01-01');
  });

  it('computes day boundaries', () => {
    expect(startOfDayColombo('2026-12-11').toISOString()).toBe('2026-12-10T18:30:00.000Z');
    expect(endOfDayColombo('2026-12-11').toISOString()).toBe('2026-12-11T18:29:59.999Z');
  });

  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });

  it('finds the start of the month', () => {
    expect(startOfMonth('2026-12-11')).toBe('2026-12-01');
  });

  it('validates date strings', () => {
    expect(isDateString('2026-02-28')).toBe(true);
    expect(isDateString('2026-02-30')).toBe(false);
    expect(isDateString('2026-2-3')).toBe(false);
    expect(() => addDays('nope', 1)).toThrow(RangeError);
  });

  it('formats dates and times in Colombo', () => {
    expect(formatDate('2026-12-11')).toBe('11 Dec 2026');
    expect(formatDate('2026-12-10T18:30:00Z')).toBe('11 Dec 2026');
    expect(formatDateTime('2026-12-10T18:30:00Z')).toBe('11 Dec 2026, 00:00');
  });
});

describe('formatShortDate', () => {
  it('writes the day and month', () => {
    expect(formatShortDate('2026-12-11')).toBe('11 Dec');
    expect(formatShortDate('2026-01-05')).toBe('5 Jan');
  });

  it('refuses a bad date', () => {
    expect(() => formatShortDate('2026-13-01')).toThrow(RangeError);
  });
});
