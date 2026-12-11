import { describe, expect, it } from 'vitest';
import {
  auditAction,
  canDeactivate,
  createdValues,
  customerSchema,
  emptyCustomerValues,
  findCodeConflict,
  isCompleteCustomer,
  isOverLimit,
  mapsUrl,
  mapsUrlFromText,
  openingSchema,
  parseCustomer,
  parseLkPhone,
  phoneSearchText,
  storedChanges,
  storedFieldsOf,
  toFormValues,
  toLocalPhone,
  toStoredFields,
  type CustomerFormValues,
} from './customers';

function valid(overrides: Partial<CustomerFormValues> = {}): CustomerFormValues {
  return {
    ...emptyCustomerValues({ creditDays: 14 }),
    code: 'shop-001',
    name: 'Perera Stores',
    phone: '0771234567',
    ...overrides,
  };
}

function messages(values: unknown): Record<string, string> {
  const result = customerSchema.safeParse(values);
  if (result.success) return {};
  // The form shows the first problem per field, so keep the first too.
  const found: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0]);
    if (!(field in found)) found[field] = issue.message;
  }
  return found;
}

describe('parseLkPhone', () => {
  it('stores a mobile as +947XXXXXXXX', () => {
    expect(parseLkPhone('0771234567')).toBe('+94771234567');
    expect(parseLkPhone(' 077 123-4567 ')).toBe('+94771234567');
  });

  it('accepts a landline as +94 and nine digits', () => {
    expect(parseLkPhone('0112345678')).toBe('+94112345678');
    expect(parseLkPhone('(081) 223 4567')).toBe('+94812234567');
  });

  it('rejects numbers that are neither mobile nor landline when strict', () => {
    for (const bad of [
      '',
      'abc',
      '771234567',
      '+94771234567',
      '07712345',
      '07712345678',
      '0012345678',
      '1234567',
      '011234567',
    ]) {
      expect(parseLkPhone(bad)).toBeNull();
    }
  });

  it('accepts international forms and a dropped leading zero when lenient', () => {
    expect(parseLkPhone('+94771234567', true)).toBe('+94771234567');
    expect(parseLkPhone('94771234567', true)).toBe('+94771234567');
    expect(parseLkPhone('771234567', true)).toBe('+94771234567');
    expect(parseLkPhone('112345678', true)).toBe('+94112345678');
    expect(parseLkPhone('+94112345678', true)).toBe('+94112345678');
    expect(parseLkPhone('12345', true)).toBeNull();
  });
});

describe('toLocalPhone', () => {
  it('shows stored numbers the way people type them', () => {
    expect(toLocalPhone('+94771234567')).toBe('0771234567');
    expect(toLocalPhone('+94112345678')).toBe('0112345678');
    expect(toLocalPhone('not a phone')).toBe('not a phone');
  });
});

describe('customerSchema', () => {
  it('accepts a minimal valid customer and upper-cases the code', () => {
    const result = customerSchema.safeParse(valid());
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.code).toBe('SHOP-001');
  });

  it('requires a code, a name and a phone', () => {
    const found = messages(valid({ code: '', name: '', phone: '' }));
    expect(found.code).toBe('customers.error.code');
    expect(found.name).toBe('customers.error.required');
    expect(found.phone).toBe('customers.error.required');
  });

  it('rejects a bad primary or second phone', () => {
    expect(messages(valid({ phone: '12345' })).phone).toBe('customers.error.phone');
    expect(messages(valid({ phone2: '0771' })).phone2).toBe('customers.error.phone');
    expect(messages(valid({ phone2: '0112345678' }))).toEqual({});
  });

  it('rejects a code with spaces or slashes', () => {
    expect(messages(valid({ code: 'A B' })).code).toBe('customers.error.code');
    expect(messages(valid({ code: 'A/B' })).code).toBe('customers.error.code');
  });

  it('needs both coordinates or neither, inside the valid range', () => {
    expect(messages(valid({ latitude: '6.9271' })).longitude).toBe(
      'customers.error.coordinatePair',
    );
    expect(messages(valid({ longitude: '79.86' })).latitude).toBe('customers.error.coordinatePair');
    expect(messages(valid({ latitude: '91', longitude: '79.8' })).latitude).toBe(
      'customers.error.latitude',
    );
    expect(messages(valid({ latitude: '6.9', longitude: '181' })).longitude).toBe(
      'customers.error.longitude',
    );
    expect(messages(valid({ latitude: 'north', longitude: '79.8' })).latitude).toBe(
      'customers.error.latitude',
    );
    expect(messages(valid({ latitude: '6.9271', longitude: '79.8612' }))).toEqual({});
    expect(messages(valid({ latitude: '-6.9', longitude: '-79.8' }))).toEqual({});
  });

  it('keeps money in whole cents and days in range', () => {
    expect(messages(valid({ creditLimit: 12.5 })).creditLimit).toBe('customers.error.integer');
    expect(messages(valid({ creditLimit: -1 })).creditLimit).toBe('customers.error.creditLimit');
    expect(messages(valid({ creditDays: 400 })).creditDays).toBe('customers.error.days');
    expect(messages(valid({ creditLimit: 5_000_000, creditDays: 30 }))).toEqual({});
  });

  it('rejects an unknown customer type', () => {
    expect(messages({ ...valid(), customerType: 'kiosk' }).customerType).toBe(
      'customers.error.required',
    );
  });
});

describe('stored shape', () => {
  it('stores phones in +94 form, dedupes them and keeps coordinates numeric', () => {
    const stored = toStoredFields(
      valid({
        phone: '0771234567',
        phone2: '077 123 4567',
        latitude: '6.9271',
        longitude: '79.8612',
      }),
    );
    expect(stored.phones).toEqual(['+94771234567']);
    expect(stored.latitude).toBe(6.9271);
    expect(stored.longitude).toBe(79.8612);
    expect(stored.nameLower).toBe('perera stores');
    expect(stored.code).toBe('SHOP-001');
  });

  it('stores no coordinates when they are blank', () => {
    const stored = toStoredFields(valid());
    expect(stored.latitude).toBeNull();
    expect(stored.longitude).toBeNull();
  });

  it('round-trips through the form shape', () => {
    const values = valid({
      phone2: '0112345678',
      latitude: '6.9',
      longitude: '79.8',
      routeId: 'r1',
    });
    const back = toFormValues(toStoredFields(values));
    expect(back).toEqual({ ...values, code: 'SHOP-001' });
  });
});

describe('parseCustomer', () => {
  it('fills defaults for a sparse document and reads legacy single phone', () => {
    const customer = parseCustomer('c1', { name: 'Shop', phone: '+94771234567' });
    expect(customer.phones).toEqual(['+94771234567']);
    expect(customer.balance).toBe(0);
    expect(customer.active).toBe(true);
    expect(customer.customerType).toBe('retail');
    expect(customer.nameLower).toBe('shop');
    expect(customer.mergedFrom).toEqual([]);
    expect(customer.mergedInto).toBe('');
  });

  it('reads the merged-from note and drops malformed entries', () => {
    const customer = parseCustomer('c1', {
      mergedFrom: [{ id: 'c2', code: 'A', name: 'Old', at: '2026-12-01' }, 'junk', { code: 'x' }],
    });
    expect(customer.mergedFrom).toEqual([{ id: 'c2', code: 'A', name: 'Old', at: '2026-12-01' }]);
  });

  it('does not treat a float balance as money', () => {
    expect(parseCustomer('c1', { balance: 10.5 }).balance).toBe(0);
  });
});

describe('audit helpers', () => {
  const before = toStoredFields(valid());

  it('lists only changed fields', () => {
    const after = toStoredFields(valid({ name: 'Perera Super', creditLimit: 100000 }));
    const changes = storedChanges(before, after);
    expect(Object.keys(changes.new).sort()).toEqual(['creditLimit', 'name']);
    expect(changes.old.name).toBe('Perera Stores');
  });

  it('reports nothing for an unchanged save', () => {
    expect(storedChanges(before, toStoredFields(valid()))).toEqual({ old: {}, new: {} });
  });

  it('names the action', () => {
    const inactive = { ...before, active: false };
    expect(auditAction(null, before)).toBe('customer.create');
    expect(auditAction(before, inactive)).toBe('customer.deactivate');
    expect(auditAction(inactive, before)).toBe('customer.reactivate');
    expect(auditAction(before, before)).toBe('customer.update');
    expect(createdValues(before).old).toEqual({});
  });

  it('diffs a stored customer the same way as its form values', () => {
    const customer = parseCustomer('c1', { ...before, distributorId: 'd1' });
    expect(storedChanges(storedFieldsOf(customer), before)).toEqual({ old: {}, new: {} });
  });
});

describe('helpers', () => {
  it('finds a code clash case-insensitively, ignoring the customer itself', () => {
    const others = [{ id: 'a', code: 'SHOP-1' }];
    expect(findCodeConflict('shop-1', others, null)).toBe(true);
    expect(findCodeConflict('shop-1', others, 'a')).toBe(false);
    expect(findCodeConflict('', others, null)).toBe(false);
  });

  it('flags over the credit limit only when a limit is set', () => {
    expect(isOverLimit({ balance: 600, creditLimit: 500 })).toBe(true);
    expect(isOverLimit({ balance: 500, creditLimit: 500 })).toBe(false);
    expect(isOverLimit({ balance: 99999, creditLimit: 0 })).toBe(false);
  });

  it('only lets a customer with no balance be deactivated', () => {
    expect(canDeactivate({ balance: 0 })).toBe(true);
    expect(canDeactivate({ balance: 100 })).toBe(false);
    expect(canDeactivate({ balance: -100 })).toBe(false);
  });

  it('builds a Maps link only for a complete, valid pin', () => {
    expect(mapsUrl(6.9271, 79.8612)).toBe(
      'https://www.google.com/maps/search/?api=1&query=6.9271,79.8612',
    );
    expect(mapsUrl(null, 79.8)).toBeNull();
    expect(mapsUrlFromText('6.9271', '79.8612')).toContain('query=6.9271,79.8612');
    expect(mapsUrlFromText('', '79.8')).toBeNull();
    expect(mapsUrlFromText('95', '79.8')).toBeNull();
  });

  it('searches phones in both the typed and the stored form', () => {
    const text = phoneSearchText({ phones: ['+94771234567'] });
    expect(text).toContain('0771234567');
    expect(text).toContain('+94771234567');
  });

  it('checks a draft is complete', () => {
    expect(isCompleteCustomer(valid())).toBe(true);
    expect(isCompleteCustomer(valid({ code: '' }))).toBe(false);
  });
});

describe('openingSchema', () => {
  it('accepts a positive whole-cent amount and a real date', () => {
    expect(openingSchema.safeParse({ amount: 150000, date: '2026-12-01', note: '' }).success).toBe(
      true,
    );
  });

  it('rejects zero, fractions of a cent, a missing amount and a bad date', () => {
    for (const amount of [0, -5, 10.5, null]) {
      expect(openingSchema.safeParse({ amount, date: '2026-12-01', note: '' }).success).toBe(false);
    }
    expect(openingSchema.safeParse({ amount: 100, date: '2026-02-30', note: '' }).success).toBe(
      false,
    );
  });
});
