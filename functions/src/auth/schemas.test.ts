import { describe, expect, it } from 'vitest';
import { createCompanySchema, createUserSchema, parseInput } from './schemas';
import { generateTemporaryPassword } from './password';
import { formatDocumentNumber } from './counter';

describe('createCompanySchema', () => {
  const base = {
    name: 'Demo Foods',
    mode: 'principal',
    invoicePrefix: 'dm',
    ownerEmail: ' Owner@Example.com ',
    ownerName: 'Owner One',
  };

  it('normalises email and invoice prefix and defaults the plan', () => {
    const parsed = parseInput(createCompanySchema, base);
    expect(parsed.ownerEmail).toBe('owner@example.com');
    expect(parsed.invoicePrefix).toBe('DM');
    expect(parsed.plan).toBe('standard');
  });

  it('rejects an unknown mode', () => {
    expect(() => parseInput(createCompanySchema, { ...base, mode: 'self' })).toThrow(/mode/);
  });
});

describe('createUserSchema', () => {
  it('does not accept the owner role', () => {
    expect(() =>
      parseInput(createUserSchema, {
        email: 'a@b.co',
        displayName: 'Alice',
        role: 'owner',
      }),
    ).toThrow(/role/);
  });

  it('turns missing optional ids into null', () => {
    const parsed = parseInput(createUserSchema, {
      email: 'a@b.co',
      displayName: 'Alice',
      role: 'rep',
    });
    expect(parsed.distributorId).toBeNull();
    expect(parsed.vehicleId).toBeNull();
    expect(parsed.phone).toBeNull();
  });
});

describe('generateTemporaryPassword', () => {
  it('has the requested length and all character classes', () => {
    const password = generateTemporaryPassword();
    expect(password).toHaveLength(14);
    expect(password).toMatch(/[A-Z]/);
    expect(password).toMatch(/[a-z]/);
    expect(password).toMatch(/[0-9]/);
  });

  it('differs between calls', () => {
    expect(generateTemporaryPassword()).not.toBe(generateTemporaryPassword());
  });
});

describe('formatDocumentNumber', () => {
  it('pads to six digits', () => {
    expect(formatDocumentNumber('ORD', 123)).toBe('ORD-000123');
    expect(formatDocumentNumber('DB', 1234567)).toBe('DB-1234567');
  });
});
