import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';

describe('toCsv', () => {
  it('joins rows with CRLF and cells with commas', () => {
    expect(
      toCsv([
        ['a', 'b'],
        [1, 2],
      ]),
    ).toBe('a,b\r\n1,2');
  });

  it('quotes cells with commas, quotes and line breaks', () => {
    expect(toCsv([['a,b', 'say "hi"', 'x\ny']])).toBe('"a,b","say ""hi""","x\ny"');
  });

  it('writes empty cells for null and undefined, and booleans as words', () => {
    expect(toCsv([[null, undefined, true, false]])).toBe(',,true,false');
  });

  it('keeps numbers as they are, including negatives', () => {
    expect(toCsv([[-5, 0, 12.5]])).toBe('-5,0,12.5');
  });

  it('neutralises formula injection in text', () => {
    expect(toCsv([['=SUM(A1)', '+1', '@cmd', '-x']])).toBe("'=SUM(A1),'+1,'@cmd,'-x");
  });

  it('returns an empty string for no rows', () => {
    expect(toCsv([])).toBe('');
  });
});
