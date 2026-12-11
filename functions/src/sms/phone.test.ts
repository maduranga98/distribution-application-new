import { describe, expect, it } from 'vitest';
import { normalizeLkMobile } from './phone';

describe('normalizeLkMobile', () => {
  it.each([
    ['0771234567', '+94771234567'],
    ['077 123 4567', '+94771234567'],
    ['077-123-4567', '+94771234567'],
    ['+94771234567', '+94771234567'],
    ['94771234567', '+94771234567'],
    ['0094771234567', '+94771234567'],
    ['771234567', '+94771234567'],
    ['  (077) 1234567 ', '+94771234567'],
  ])('accepts %s', (input, expected) => {
    expect(normalizeLkMobile(input)).toBe(expected);
  });

  it.each(['', '0112345678', '077123456', '07712345678', '+9477123456a', '+44771234567', 'abc'])(
    'rejects %s',
    (input) => {
      expect(normalizeLkMobile(input)).toBeNull();
    },
  );
});
