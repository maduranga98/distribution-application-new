import { describe, expect, it } from 'vitest';
import { mapReceiptStatus, tokensMatch } from './delivery';

describe('mapReceiptStatus', () => {
  it.each([
    ['DELIVERED', 'delivered'],
    ['Delivered to handset', 'delivered'],
    ['UNDELIVERED', 'failed'],
    ['FAILED', 'failed'],
    ['rejected', 'failed'],
    ['EXPIRED', 'failed'],
  ])('%s', (input, expected) => {
    expect(mapReceiptStatus(input)).toBe(expected);
  });

  it('ignores in-flight and unknown values', () => {
    expect(mapReceiptStatus('ACCEPTED')).toBeNull();
    expect(mapReceiptStatus('')).toBeNull();
    expect(mapReceiptStatus(7)).toBeNull();
  });
});

describe('tokensMatch', () => {
  it('needs the exact token and never matches an empty one', () => {
    expect(tokensMatch('abc', 'abc')).toBe(true);
    expect(tokensMatch('abd', 'abc')).toBe(false);
    expect(tokensMatch('ab', 'abc')).toBe(false);
    expect(tokensMatch('', '')).toBe(false);
  });
});
