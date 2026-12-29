import { describe, expect, it } from 'vitest';
import {
  auditAction,
  createdValues,
  deactivationBlockers,
  distinctAreas,
  distributorSchema,
  emptyDistributorValues,
  filterDistributors,
  findConflicts,
  loginSchema,
  parseDistributor,
  parseLkMobile,
  storedChanges,
  storedFieldsOf,
  toFormValues,
  toLocalMobile,
  toStoredFields,
  type DistributorFormValues,
} from './distributors';

function valid(overrides: Partial<DistributorFormValues> = {}): DistributorFormValues {
  return {
    ...emptyDistributorValues(30),
    code: 'dst-001',
    name: 'Perera Distributors',
    ownerName: 'Nimal Perera',
    phone: '0771234567',
    ...overrides,
  };
}

function messages(values: unknown): Record<string, string> {
  const result = distributorSchema.safeParse(values);
  if (result.success) return {};
  return Object.fromEntries(result.error.issues.map((i) => [String(i.path[0]), i.message]));
}

describe('parseLkMobile', () => {
  it('stores 07XXXXXXXX as +947XXXXXXXX', () => {
    expect(parseLkMobile('0771234567')).toBe('+94771234567');
    expect(parseLkMobile(' 077 123-4567 ')).toBe('+94771234567');
  });

  it('rejects other formats when strict', () => {
    for (const bad of ['', '771234567', '+94771234567', '0112345678', '07712345', '07712345678']) {
      expect(parseLkMobile(bad)).toBeNull();
    }
  });

  it('accepts international forms and a dropped leading zero when lenient', () => {
    for (const ok of ['+94771234567', '94771234567', '771234567', '0771234567']) {
      expect(parseLkMobile(ok, true)).toBe('+94771234567');
    }
    expect(parseLkMobile('0112345678', true)).toBeNull();
  });

  it('shows stored numbers the way people type them', () => {
    expect(toLocalMobile('+94771234567')).toBe('0771234567');
    expect(toLocalMobile('not a number')).toBe('not a number');
  });
});

describe('distributorSchema', () => {
  it('accepts a valid distributor and upper-cases the code', () => {
    const result = distributorSchema.safeParse(valid());
    expect(result.success).toBe(true);
    expect(result.data?.code).toBe('DST-001');
  });

  it('requires code, name, owner and phone', () => {
    const errors = messages(valid({ code: '', name: ' ', ownerName: '', phone: '' }));
    expect(Object.keys(errors).sort()).toEqual(['code', 'name', 'ownerName', 'phone']);
  });

  it('checks the phone and SMS number formats', () => {
    expect(messages(valid({ phone: '12345' })).phone).toBe('distributors.error.phone');
    expect(messages(valid({ smsNumber: '12345' })).smsNumber).toBe('distributors.error.phone');
    expect(messages(valid({ smsNumber: '0712345678' }))).toEqual({});
  });

  it('checks email shape only when given', () => {
    expect(messages(valid({ email: 'nope' })).email).toBe('distributors.error.email');
    expect(messages(valid({ email: 'a@b.lk' }))).toEqual({});
  });

  it('limits trade discount to whole numbers 0 to 100', () => {
    expect(messages(valid({ tradeDiscountPercent: 101 })).tradeDiscountPercent).toBe(
      'distributors.error.percent',
    );
    expect(messages(valid({ tradeDiscountPercent: -1 })).tradeDiscountPercent).toBe(
      'distributors.error.percent',
    );
    expect(messages(valid({ tradeDiscountPercent: 2.5 })).tradeDiscountPercent).toBe(
      'distributors.error.integer',
    );
    expect(messages(valid({ tradeDiscountPercent: 100 }))).toEqual({});
    expect(messages(valid({ tradeDiscountPercent: 0 }))).toEqual({});
  });

  it('limits credit limit to non-negative integer cents', () => {
    expect(messages(valid({ creditLimit: -1 })).creditLimit).toBe('distributors.error.creditLimit');
    expect(messages(valid({ creditLimit: 10.5 })).creditLimit).toBe('distributors.error.integer');
    expect(messages(valid({ creditLimit: Number.NaN })).creditLimit).toBe(
      'distributors.error.number',
    );
    expect(messages(valid({ creditLimit: 25_000_000 }))).toEqual({});
  });

  it('limits payment terms to 0 to 365 days', () => {
    expect(messages(valid({ paymentTermsDays: 366 })).paymentTermsDays).toBe(
      'distributors.error.days',
    );
    expect(messages(valid({ paymentTermsDays: 365 }))).toEqual({});
  });

  it('rejects codes with spaces or symbols', () => {
    expect(messages(valid({ code: 'A B' })).code).toBe('distributors.error.code');
    expect(messages(valid({ code: 'A' })).code).toBe('distributors.error.code');
  });
});

describe('stored shape', () => {
  it('stores E.164 phones and defaults the SMS number to the phone', () => {
    const stored = toStoredFields(valid({ code: ' dst-001 ' }));
    expect(stored.code).toBe('DST-001');
    expect(stored.phone).toBe('+94771234567');
    expect(stored.smsNumber).toBe('+94771234567');
    expect(toStoredFields(valid({ smsNumber: '0712345678' })).smsNumber).toBe('+94712345678');
  });

  it('round-trips through the form shape', () => {
    const stored = toStoredFields(valid({ smsNumber: '0712345678', creditLimit: 500_000 }));
    expect(toStoredFields(toFormValues(stored))).toEqual(stored);
  });

  it('reads documents tolerantly', () => {
    const parsed = parseDistributor('d1', { name: 'X', balance: 'bad', creditLimit: 1.5 });
    expect(parsed).toMatchObject({ id: 'd1', name: 'X', balance: 0, creditLimit: 0, active: true });
    expect(parseDistributor('d2', null).name).toBe('');
    expect(parseDistributor('d3', { active: false, balance: -500 })).toMatchObject({
      active: false,
      balance: -500,
    });
  });
});

describe('audit helpers', () => {
  const base = toStoredFields(valid());

  it('records only changed fields on update', () => {
    const changes = storedChanges(base, { ...base, creditLimit: 100, area: 'Kandy' });
    expect(changes).toEqual({
      old: { creditLimit: 0, area: '' },
      new: { creditLimit: 100, area: 'Kandy' },
    });
    expect(storedChanges(base, base)).toEqual({ old: {}, new: {} });
  });

  it('records everything on create', () => {
    expect(createdValues(base)).toEqual({ old: {}, new: base });
  });

  it('names the action for create, update and deactivate', () => {
    expect(auditAction(null, base)).toBe('distributor.create');
    expect(auditAction(base, { ...base, name: 'New' })).toBe('distributor.update');
    expect(auditAction(base, { ...base, active: false })).toBe('distributor.deactivate');
    expect(auditAction({ ...base, active: false }, base)).toBe('distributor.update');
  });

  it('keeps stored fields free of derived values', () => {
    const d = parseDistributor('d1', { ...base, balance: 5000 });
    expect(storedFieldsOf(d)).toEqual(base);
  });
});

describe('findConflicts', () => {
  const others = [
    { id: 'a', code: 'DST-001', phone: '+94771234567' },
    { id: 'b', code: 'DST-002', phone: '+94712345678' },
  ];

  it('finds a taken code, ignoring case', () => {
    expect(findConflicts({ code: 'dst-001', phone: '+94700000000' }, others, null)).toEqual({
      code: true,
      phone: false,
    });
  });

  it('finds a taken phone', () => {
    expect(findConflicts({ code: 'NEW', phone: '+94712345678' }, others, null)).toEqual({
      code: false,
      phone: true,
    });
  });

  it('does not conflict with itself', () => {
    expect(findConflicts({ code: 'DST-001', phone: '+94771234567' }, others, 'a')).toEqual({
      code: false,
      phone: false,
    });
  });
});

describe('deactivationBlockers', () => {
  it('allows a zero balance with no open orders', () => {
    expect(deactivationBlockers({ balance: 0, hasOpenOrders: false })).toEqual([]);
  });

  it('blocks on any non-zero balance, owed or in credit', () => {
    expect(deactivationBlockers({ balance: 100, hasOpenOrders: false })).toEqual([
      { kind: 'balance', balance: 100 },
    ]);
    expect(deactivationBlockers({ balance: -100, hasOpenOrders: false })).toHaveLength(1);
  });

  it('blocks on open orders and lists every reason', () => {
    expect(deactivationBlockers({ balance: 0, hasOpenOrders: true })).toEqual([
      { kind: 'openOrders' },
    ]);
    expect(deactivationBlockers({ balance: 5, hasOpenOrders: true })).toHaveLength(2);
  });
});

describe('listing helpers', () => {
  const list = [
    parseDistributor('1', { name: 'A', area: 'Kandy', active: true }),
    parseDistributor('2', { name: 'B', area: 'Galle', active: false }),
    parseDistributor('3', { name: 'C', area: 'Kandy', active: false }),
    parseDistributor('4', { name: 'D', area: '', active: true }),
  ];

  it('filters by status and area', () => {
    const ids = (status: 'all' | 'active' | 'inactive', area: string) =>
      filterDistributors(list, { status, area }).map((item) => item.id);
    expect(ids('all', '')).toEqual(['1', '2', '3', '4']);
    expect(ids('active', '')).toEqual(['1', '4']);
    expect(ids('inactive', 'Kandy')).toEqual(['3']);
  });

  it('lists distinct areas, sorted, without blanks', () => {
    expect(distinctAreas(list)).toEqual(['Galle', 'Kandy']);
  });
});

describe('loginSchema', () => {
  it('accepts a name, email and optional phone', () => {
    expect(
      loginSchema.safeParse({ displayName: 'Nimal', email: 'n@x.lk', phone: '' }).success,
    ).toBe(true);
    expect(
      loginSchema.safeParse({ displayName: 'Nimal', email: 'n@x.lk', phone: '0771234567' }).success,
    ).toBe(true);
  });

  it('accepts a username in place of an email', () => {
    expect(
      loginSchema.safeParse({ displayName: 'Nimal', email: 'kandy.foods', phone: '' }).success,
    ).toBe(true);
  });

  it('rejects a short name, bad email and bad phone', () => {
    const result = loginSchema.safeParse({ displayName: 'N', email: 'a@b', phone: '123' });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path[0]).sort()).toEqual([
      'displayName',
      'email',
      'phone',
    ]);
  });
});
