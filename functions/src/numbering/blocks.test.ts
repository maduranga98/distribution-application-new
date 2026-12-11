import { describe, expect, it } from 'vitest';
import { BLOCK_SIZE, MAX_INVOICE_SEQUENCE, nextBlockRange, rangesOverlap } from './blocks';

describe('nextBlockRange', () => {
  it('starts at 1 for a rep with no blocks', () => {
    expect(nextBlockRange(0)).toEqual({ start: 1, end: 300 });
  });

  it('continues directly after the last block', () => {
    expect(nextBlockRange(300)).toEqual({ start: 301, end: 600 });
    expect(nextBlockRange(600)).toEqual({ start: 601, end: 900 });
  });

  it('always holds BLOCK_SIZE numbers', () => {
    const { start, end } = nextBlockRange(1500);
    expect(end - start + 1).toBe(BLOCK_SIZE);
  });

  it('refuses to pass six digits', () => {
    const last = MAX_INVOICE_SEQUENCE - BLOCK_SIZE;
    expect(nextBlockRange(last).end).toBe(MAX_INVOICE_SEQUENCE);
    expect(() => nextBlockRange(last + 1)).toThrow(RangeError);
  });

  it('rejects bad input', () => {
    expect(() => nextBlockRange(-1)).toThrow(RangeError);
    expect(() => nextBlockRange(1.5)).toThrow(RangeError);
  });
});

describe('rangesOverlap', () => {
  it('detects shared numbers, including a single shared edge', () => {
    expect(rangesOverlap({ start: 1, end: 300 }, { start: 300, end: 599 })).toBe(true);
    expect(rangesOverlap({ start: 1, end: 300 }, { start: 301, end: 600 })).toBe(false);
  });
});
