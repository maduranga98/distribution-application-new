import { describe, expect, it } from 'vitest';
import {
  assignVehicleSchema,
  createCompanySchema,
  createUserSchema,
  parseInput,
  updateUserSchema,
} from './schemas';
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
      role: 'store',
    });
    expect(parsed.distributorId).toBeNull();
    expect(parsed.vehicleId).toBeNull();
    expect(parsed.phone).toBeNull();
    expect(parsed.dailyCashLimit).toBe(0);
  });

  it('needs a rep code for a rep and an email for everyone else', () => {
    expect(() =>
      parseInput(createUserSchema, { email: 'a@b.co', displayName: 'Alice', role: 'rep' }),
    ).toThrow(/repCode/);
    expect(() => parseInput(createUserSchema, { displayName: 'Alice', role: 'store' })).toThrow(
      /email/,
    );
    expect(() =>
      parseInput(createUserSchema, {
        email: 'a@b.co',
        repCode: 'ABC',
        displayName: 'Alice',
        role: 'store',
      }),
    ).toThrow(/repCode/);
  });

  it('upper-cases the rep code and accepts only 3 to 4 letters or digits', () => {
    const parsed = parseInput(createUserSchema, {
      repCode: ' ab1 ',
      displayName: 'Alice',
      role: 'rep',
      dailyCashLimit: 5_000_000,
    });
    expect(parsed.repCode).toBe('AB1');
    expect(parsed.dailyCashLimit).toBe(5_000_000);
    for (const bad of ['AB', 'ABCDE', 'A-B', 'ab 1']) {
      expect(() =>
        parseInput(createUserSchema, { repCode: bad, displayName: 'Alice', role: 'rep' }),
      ).toThrow(/repCode/);
    }
  });

  it('keeps the daily cash limit an integer of cents', () => {
    expect(() =>
      parseInput(createUserSchema, {
        repCode: 'ABC',
        displayName: 'Alice',
        role: 'rep',
        dailyCashLimit: 10.5,
      }),
    ).toThrow(/dailyCashLimit/);
    expect(() =>
      parseInput(createUserSchema, {
        repCode: 'ABC',
        displayName: 'Alice',
        role: 'rep',
        dailyCashLimit: -1,
      }),
    ).toThrow(/dailyCashLimit/);
  });
});

describe('updateUserSchema', () => {
  it('leaves fields that were not sent undefined, and lets a vehicle be cleared', () => {
    const parsed = parseInput(updateUserSchema, { uid: 'u1', vehicleId: null });
    expect(parsed.vehicleId).toBeNull();
    expect(parsed.displayName).toBeUndefined();
    expect(parsed.phone).toBeUndefined();
    expect(parsed.repCode).toBeUndefined();
  });

  it('never accepts the owner role or a distributor change', () => {
    expect(() => parseInput(updateUserSchema, { uid: 'u1', role: 'owner' })).toThrow(/role/);
    const parsed = parseInput(updateUserSchema, { uid: 'u1', distributorId: 'other' });
    expect('distributorId' in parsed).toBe(false);
  });
});

describe('assignVehicleSchema', () => {
  it('treats a missing rep as unassign', () => {
    expect(parseInput(assignVehicleSchema, { vehicleId: 'v1' }).repId).toBeNull();
    expect(parseInput(assignVehicleSchema, { vehicleId: 'v1', repId: 'r1' }).repId).toBe('r1');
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
