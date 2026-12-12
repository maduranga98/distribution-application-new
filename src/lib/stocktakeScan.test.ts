import { describe, expect, it } from 'vitest';
import { addOne, countProgress, findScanned } from './stocktakeScan';

describe('scanning', () => {
  const products = [
    { id: 'p1', barcode: '4791234567890', code: 'SOAP' },
    { id: 'p2', barcode: '', code: 'TEA' },
  ];

  it('finds a product by barcode, then by code, ignoring the scanner newline', () => {
    expect(findScanned(products, '4791234567890\n')).toBe('p1');
    expect(findScanned(products, 'TEA')).toBe('p2');
    expect(findScanned(products, '123')).toBeNull();
    expect(findScanned(products, '   ')).toBeNull();
  });

  it('never matches an empty barcode', () => {
    expect(findScanned([{ id: 'p9', barcode: '', code: 'X' }], '')).toBeNull();
  });

  it('adds one per scan, starting an uncounted line at 1', () => {
    expect(addOne(null)).toBe(1);
    expect(addOne(0)).toBe(1);
    expect(addOne(7)).toBe(8);
  });

  it('counts progress', () => {
    expect(
      countProgress([
        { productId: 'a', expected: 1, counted: 0 },
        { productId: 'b', expected: 1, counted: null },
      ]),
    ).toEqual({ counted: 1, total: 2 });
  });
});
