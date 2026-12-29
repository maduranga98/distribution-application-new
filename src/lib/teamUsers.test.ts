import { describe, expect, it } from 'vitest';
import {
  assignableRoles,
  buildCreatePayload,
  buildUpdatePayload,
  canManageUser,
  emptyUserValues,
  filterUsers,
  findRepCodeConflict,
  formatInvoiceNumber,
  isValidRepCode,
  loginLabel,
  normalizeRepCode,
  parseTeamUser,
  repLoginEmail,
  userFormSchema,
  userToFormValues,
  type TeamUser,
  type UserFormValues,
} from './teamUsers';

function user(overrides: Partial<TeamUser> = {}): TeamUser {
  return {
    uid: 'u1',
    displayName: 'Nimal Perera',
    email: 'abc@co1.rep.local',
    phone: '+94771234567',
    role: 'rep',
    distributorId: 'd1',
    vehicleId: null,
    repCode: 'ABC',
    dailyCashLimit: 500_000,
    active: true,
    createdAt: null,
    ...overrides,
  };
}

function values(overrides: Partial<UserFormValues> = {}): UserFormValues {
  return { ...emptyUserValues('d1'), displayName: 'Nimal Perera', repCode: 'ABC', ...overrides };
}

function firstIssue(input: UserFormValues): { path: string; message: string } | null {
  const result = userFormSchema.safeParse(input);
  if (result.success) return null;
  const issue = result.error.issues[0];
  return issue ? { path: String(issue.path[0]), message: issue.message } : null;
}

describe('rep codes', () => {
  it('accepts 3 or 4 letters or digits in either case', () => {
    expect(isValidRepCode('abc')).toBe(true);
    expect(isValidRepCode(' A1B2 ')).toBe(true);
    expect(isValidRepCode('AB')).toBe(false);
    expect(isValidRepCode('ABCDE')).toBe(false);
    expect(isValidRepCode('A-B')).toBe(false);
  });

  it('normalises and builds the hidden login and invoice number', () => {
    expect(normalizeRepCode(' ab1 ')).toBe('AB1');
    expect(repLoginEmail('Co123', 'AB12')).toBe('ab12@co123.rep.local');
    expect(formatInvoiceNumber('abc', 123)).toBe('INV-ABC-000123');
  });

  it('finds a rep code another user already holds, ignoring case', () => {
    const others = [
      { uid: 'u1', repCode: 'ABC' },
      { uid: 'u2', repCode: 'XYZ' },
      { uid: 'u3', repCode: '' },
    ];
    expect(findRepCodeConflict('abc', others, null)).toBe(true);
    expect(findRepCodeConflict('ABC', others, 'u1')).toBe(false);
    expect(findRepCodeConflict('NEW', others, null)).toBe(false);
    expect(findRepCodeConflict('', others, null)).toBe(false);
  });
});

describe('parseTeamUser', () => {
  it('reads a rep document tolerantly', () => {
    const parsed = parseTeamUser('u1', {
      role: 'rep',
      displayName: 'Nimal',
      repCode: 'ABC',
      dailyCashLimit: 100,
      distributorId: 'd1',
    });
    expect(parsed).toMatchObject({
      uid: 'u1',
      role: 'rep',
      repCode: 'ABC',
      dailyCashLimit: 100,
      active: true,
      vehicleId: null,
    });
  });

  it('skips documents without a known role', () => {
    expect(parseTeamUser('u1', { displayName: 'x' })).toBeNull();
    expect(parseTeamUser('u1', { role: 'pilot' })).toBeNull();
    expect(parseTeamUser('u1', null)).toBeNull();
  });

  it('shows the rep code for reps and the email for others', () => {
    expect(loginLabel(user())).toBe('ABC');
    expect(loginLabel(user({ role: 'manager', email: 'm@x.co', repCode: '' }))).toBe('m@x.co');
  });
});

describe('filterUsers', () => {
  const list = [
    user({ uid: 'a' }),
    user({ uid: 'b', role: 'manager', active: false }),
    user({ uid: 'c', role: 'store' }),
  ];
  it('filters by role and status', () => {
    expect(filterUsers(list, { role: 'all', status: 'all' })).toHaveLength(3);
    expect(filterUsers(list, { role: 'manager', status: 'all' }).map((u) => u.uid)).toEqual(['b']);
    expect(filterUsers(list, { role: 'all', status: 'active' }).map((u) => u.uid)).toEqual([
      'a',
      'c',
    ]);
    expect(filterUsers(list, { role: 'all', status: 'inactive' }).map((u) => u.uid)).toEqual(['b']);
  });
});

describe('userFormSchema', () => {
  it('accepts a rep with a code', () => {
    expect(firstIssue(values())).toBeNull();
  });

  it('upper-cases the rep code', () => {
    const result = userFormSchema.parse(values({ repCode: 'ab1' }));
    expect(result.repCode).toBe('AB1');
  });

  it('allows an empty rep code, which is then generated', () => {
    expect(firstIssue(values({ repCode: '' }))).toBeNull();
    expect(buildCreatePayload(userFormSchema.parse(values({ repCode: '' })))).not.toHaveProperty(
      'repCode',
    );
  });

  it('rejects bad rep codes', () => {
    for (const repCode of ['AB', 'ABCDE', 'A B', 'A-B']) {
      expect(firstIssue(values({ repCode }))).toEqual({
        path: 'repCode',
        message: 'team.error.repCode',
      });
    }
  });

  it('needs an email for everyone but reps', () => {
    expect(firstIssue(values({ role: 'store', repCode: '', email: '' }))?.path).toBe('email');
    expect(firstIssue(values({ role: 'store', repCode: '', email: 'a@b.co' }))).toBeNull();
  });

  it('needs a distributor for reps and distributor users only', () => {
    expect(firstIssue(values({ distributorId: '' }))?.path).toBe('distributorId');
    expect(
      firstIssue(values({ role: 'manager', repCode: '', email: 'm@x.co', distributorId: '' })),
    ).toBeNull();
  });

  it('checks the phone format and the cash limit', () => {
    expect(firstIssue(values({ phone: '12345' }))?.path).toBe('phone');
    expect(firstIssue(values({ phone: '077 123 4567' }))).toBeNull();
    expect(firstIssue(values({ dailyCashLimit: -1 }))?.path).toBe('dailyCashLimit');
    expect(firstIssue(values({ dailyCashLimit: 10.5 }))?.path).toBe('dailyCashLimit');
    expect(firstIssue(values({ dailyCashLimit: 2_500_000 }))).toBeNull();
  });
});

describe('payloads', () => {
  it('sends a rep code, never an email, for a new rep', () => {
    const payload = buildCreatePayload(
      values({ repCode: 'abc', phone: '0771234567', dailyCashLimit: 250_000, vehicleId: 'v1' }),
    );
    expect(payload).toEqual({
      role: 'rep',
      displayName: 'Nimal Perera',
      phone: '+94771234567',
      repCode: 'ABC',
      dailyCashLimit: 250_000,
      vehicleId: 'v1',
      distributorId: 'd1',
    });
    expect('email' in payload).toBe(false);
  });

  it('sends an email and no distributor for a new manager', () => {
    const payload = buildCreatePayload(
      values({ role: 'manager', repCode: '', email: ' Boss@Co.lk ', distributorId: 'd1' }),
    );
    expect(payload).toEqual({
      role: 'manager',
      displayName: 'Nimal Perera',
      phone: null,
      email: 'boss@co.lk',
    });
  });

  it('sends only what changed when editing', () => {
    const previous = user();
    expect(buildUpdatePayload(previous, userToFormValues(previous, []))).toBeNull();
    const changed = buildUpdatePayload(previous, {
      ...userToFormValues(previous, []),
      displayName: 'Nimal P.',
      vehicleId: 'v9',
      dailyCashLimit: 900_000,
    });
    expect(changed).toEqual({
      uid: 'u1',
      displayName: 'Nimal P.',
      vehicleId: 'v9',
      dailyCashLimit: 900_000,
    });
  });

  it('clears a vehicle and sends a changed rep code', () => {
    const previous = user({ vehicleId: 'v1' });
    const payload = buildUpdatePayload(previous, {
      ...userToFormValues(previous, []),
      vehicleId: '',
      repCode: 'xy9',
    });
    expect(payload).toEqual({ uid: 'u1', vehicleId: null, repCode: 'XY9' });
  });

  it('sends a role change for non-reps only', () => {
    const manager = user({ role: 'manager', repCode: '', email: 'm@x.co', distributorId: null });
    const payload = buildUpdatePayload(manager, {
      ...userToFormValues(manager, []),
      role: 'store',
    });
    expect(payload).toEqual({ uid: 'u1', role: 'store' });
  });
});

describe('assignableRoles', () => {
  it('mirrors who can create whom', () => {
    expect(assignableRoles('owner')).toContain('manager');
    expect(assignableRoles('manager')).not.toContain('manager');
    expect(assignableRoles('distributor')).toEqual(['rep']);
    expect(assignableRoles('store')).toEqual([]);
  });
});

describe('canManageUser', () => {
  const rep = { uid: 'r1', role: 'rep' as const, distributorId: 'd1' };
  const manager = { uid: 'm1', role: 'manager' as const, distributorId: null };

  it('lets owners manage everyone but themselves and other owners', () => {
    const owner = { uid: 'o1', role: 'owner' as const, distributorId: null };
    expect(canManageUser(owner, manager)).toBe(true);
    expect(canManageUser(owner, rep)).toBe(true);
    expect(canManageUser(owner, { ...owner, uid: 'o2' })).toBe(false);
    expect(canManageUser(owner, owner)).toBe(false);
  });

  it('keeps managers off other managers', () => {
    expect(canManageUser(manager, { ...manager, uid: 'm2' })).toBe(false);
    expect(canManageUser(manager, rep)).toBe(true);
  });

  it('limits a distributor to the reps of its own distributor', () => {
    const distributor = { uid: 'x1', role: 'distributor' as const, distributorId: 'd1' };
    expect(canManageUser(distributor, rep)).toBe(true);
    expect(canManageUser(distributor, { ...rep, distributorId: 'd2' })).toBe(false);
    expect(canManageUser(distributor, manager)).toBe(false);
  });

  it('gives store users and reps no rights', () => {
    expect(canManageUser({ uid: 's1', role: 'store', distributorId: null }, rep)).toBe(false);
    expect(canManageUser({ ...rep, uid: 'r9' }, rep)).toBe(false);
  });
});
