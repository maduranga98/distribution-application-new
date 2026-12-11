import { describe, expect, it } from 'vitest';
import { formatInvoiceNumber, isValidRepCode, normalizeRepCode, repLoginEmail } from './repCode';

describe('rep codes', () => {
  it('accepts 3 or 4 uppercase letters or digits', () => {
    for (const code of ['ABC', 'AB12', '123', '9Z9Z']) expect(isValidRepCode(code)).toBe(true);
  });

  it('rejects other lengths, lower case and symbols', () => {
    for (const code of ['AB', 'ABCDE', 'abc', 'A-B', 'AB ', '', 'ÅBC']) {
      expect(isValidRepCode(code)).toBe(false);
    }
  });

  it('normalises case and surrounding spaces', () => {
    expect(normalizeRepCode(' ab1 ')).toBe('AB1');
  });

  it('builds the synthetic login email in lower case', () => {
    expect(repLoginEmail('Co123AbC', 'AB12')).toBe('ab12@co123abc.rep.local');
  });

  it('formats invoice numbers with six digits', () => {
    expect(formatInvoiceNumber('ABC', 123)).toBe('INV-ABC-000123');
    expect(formatInvoiceNumber('X9Z', 999999)).toBe('INV-X9Z-999999');
  });
});
