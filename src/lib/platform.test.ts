import { describe, expect, it } from 'vitest';
import {
  NO_FILTERS,
  STEP_FIELDS,
  auditDetailText,
  auditLabel,
  canOpenPlatform,
  cellText,
  companyNameKey,
  emptyWizardValues,
  filterCompanies,
  isSupportCollection,
  loginDetailsText,
  parseAuditEntry,
  parseCompanyCounts,
  parsePlatformCompany,
  parsePlatformUser,
  parseSupportDocs,
  planSchema,
  platformUserSchema,
  stepErrors,
  supportColumns,
  switchCompanySchema,
  timeZoneOptions,
  toCreateCompanyPayload,
  withCounts,
  wizardErrors,
  type CreatedCompany,
  type PlatformCompany,
  type WizardValues,
} from './platform';

function valid(overrides: Partial<WizardValues> = {}): WizardValues {
  return {
    ...emptyWizardValues(),
    name: 'Acme Foods (Pvt) Ltd',
    legalName: 'Acme Foods Private Limited',
    phone: '+94 11 234 5678',
    email: 'Hello@Acme.lk',
    address: '12 Galle Road, Colombo',
    vatRegNo: '123456789-7000',
    mode: 'principal',
    invoicePrefix: 'acme',
    ownerName: 'Nimal Perera',
    ownerEmail: 'Nimal@Acme.lk',
    ...overrides,
  };
}

describe('canOpenPlatform', () => {
  it('needs the platformAdmin claim', () => {
    expect(canOpenPlatform({ platformAdmin: true })).toBe(true);
    expect(canOpenPlatform({ platformAdmin: false })).toBe(false);
    expect(canOpenPlatform(null)).toBe(false);
  });
});

describe('companyNameKey', () => {
  it('treats case, spacing and punctuation as the same name', () => {
    const key = companyNameKey('Acme Foods (Pvt) Ltd.');
    expect(key).toBe('acme-foods-pvt-ltd');
    expect(companyNameKey('  ACME   foods pvt ltd ')).toBe(key);
  });

  it('keeps names in other scripts apart', () => {
    expect(companyNameKey('ශ්‍රී ලංකා ආහාර')).not.toBe('');
    expect(companyNameKey('ශ්‍රී ලංකා ආහාර')).not.toBe(companyNameKey('ශ්‍රී ලංකා'));
  });

  it('is empty for a name with no letters or digits, and never contains a slash', () => {
    expect(companyNameKey('--- / ---')).toBe('');
    expect(companyNameKey('a/b')).toBe('a-b');
  });
});

describe('the wizard defaults', () => {
  it('start with the documented defaults', () => {
    const values = emptyWizardValues();
    expect(values.timezone).toBe('Asia/Colombo');
    expect(values.vatRate).toBe('18');
    expect(values.defaultPaymentTermsDays).toBe('30');
    expect(values.smsEnabled).toBe(false);
    expect(values.credentialMode).toBe('password');
    expect(values.mode).toBe('');
  });

  it('offers Asia/Colombo first among the time zones', () => {
    expect(timeZoneOptions()[0]).toBe('Asia/Colombo');
  });
});

describe('wizard validation', () => {
  it('accepts a complete principal company', () => {
    expect(wizardErrors(valid())).toEqual({});
  });

  it('asks for the name, mode, prefix and owner', () => {
    const errors = wizardErrors(emptyWizardValues());
    expect(errors.name).toBe('platform.error.required');
    expect(errors.mode).toBe('platform.error.mode');
    expect(errors.invoicePrefix).toBe('platform.error.prefix');
    expect(errors.ownerName).toBe('platform.error.required');
    expect(errors.ownerEmail).toBe('platform.error.email');
  });

  it('rejects bad emails, phones and prefixes', () => {
    const errors = wizardErrors(
      valid({ email: 'nope', phone: 'call me', invoicePrefix: 'TOO-LONG!', ownerEmail: 'a@b' }),
    );
    expect(errors.email).toBe('platform.error.email');
    expect(errors.phone).toBe('platform.error.phone');
    expect(errors.invoicePrefix).toBe('platform.error.prefix');
    expect(errors.ownerEmail).toBe('platform.error.email');
  });

  it('allows the optional fields to be blank', () => {
    const errors = wizardErrors(
      valid({ legalName: '', phone: '', email: '', address: '', vatRegNo: '' }),
    );
    expect(errors).toEqual({});
  });

  it('keeps VAT and payment terms to whole numbers in range', () => {
    expect(wizardErrors(valid({ vatRate: '18.5' })).vatRate).toBe('platform.error.number');
    expect(wizardErrors(valid({ vatRate: '101' })).vatRate).toBe('platform.error.range');
    expect(wizardErrors(valid({ vatRate: '0' })).vatRate).toBeUndefined();
    expect(wizardErrors(valid({ defaultPaymentTermsDays: '366' })).defaultPaymentTermsDays).toBe(
      'platform.error.range',
    );
    expect(wizardErrors(valid({ defaultPaymentTermsDays: '-1' })).defaultPaymentTermsDays).toBe(
      'platform.error.number',
    );
  });

  it('rejects an unknown time zone', () => {
    expect(wizardErrors(valid({ timezone: 'Mars/Olympus' })).timezone).toBe(
      'platform.error.timezone',
    );
    expect(wizardErrors(valid({ timezone: 'Asia/Kolkata' })).timezone).toBeUndefined();
  });

  it('rejects a name with no letters or digits', () => {
    expect(wizardErrors(valid({ name: '---' })).name).toBe('platform.error.nameChars');
  });

  it('needs the single distributor’s name in direct mode only', () => {
    expect(wizardErrors(valid({ mode: 'direct', distributorName: '' })).distributorName).toBe(
      'platform.error.distributorName',
    );
    expect(wizardErrors(valid({ mode: 'direct', distributorName: ' A ' })).distributorName).toBe(
      'platform.error.distributorName',
    );
    expect(wizardErrors(valid({ mode: 'direct', distributorName: 'Acme Direct' }))).toEqual({});
    expect(wizardErrors(valid({ mode: 'principal', distributorName: '' }))).toEqual({});
  });

  it('keeps the direct-mode rule even when another field is badly wrong', () => {
    const errors = wizardErrors(valid({ mode: 'direct', distributorName: '', timezone: 'Nope' }));
    expect(errors.distributorName).toBe('platform.error.distributorName');
    expect(errors.timezone).toBe('platform.error.timezone');
  });

  it('reports only the fields of the step being left', () => {
    const values = emptyWizardValues();
    expect(Object.keys(stepErrors('company', values))).toEqual(['name']);
    expect(Object.keys(stepErrors('owner', values)).sort()).toEqual(['ownerEmail', 'ownerName']);
    for (const field of Object.keys(stepErrors('setup', values))) {
      expect(STEP_FIELDS.setup).toContain(field);
    }
  });
});

describe('toCreateCompanyPayload', () => {
  it('builds the payload createCompany receives', () => {
    const payload = toCreateCompanyPayload(valid(), null);
    expect(payload).toEqual({
      name: 'Acme Foods (Pvt) Ltd',
      legalName: 'Acme Foods Private Limited',
      phone: '+94 11 234 5678',
      email: 'hello@acme.lk',
      address: '12 Galle Road, Colombo',
      vatRegNo: '123456789-7000',
      logo: null,
      mode: 'principal',
      invoicePrefix: 'ACME',
      plan: 'standard',
      timezone: 'Asia/Colombo',
      vatRate: 18,
      defaultPaymentTermsDays: 30,
      smsEnabled: false,
      distributorName: null,
      ownerName: 'Nimal Perera',
      ownerEmail: 'nimal@acme.lk',
      credentialMode: 'password',
    });
  });

  it('sends whole numbers, never floats', () => {
    const payload = toCreateCompanyPayload(
      valid({ vatRate: '15', defaultPaymentTermsDays: '45' }),
      null,
    );
    expect(Number.isInteger(payload.vatRate)).toBe(true);
    expect(payload.vatRate).toBe(15);
    expect(payload.defaultPaymentTermsDays).toBe(45);
  });

  it('carries the distributor name only in direct mode', () => {
    const direct = toCreateCompanyPayload(
      valid({ mode: 'direct', distributorName: ' Acme Direct ' }),
      null,
    );
    expect(direct.distributorName).toBe('Acme Direct');
    const principal = toCreateCompanyPayload(
      valid({ mode: 'principal', distributorName: 'Left over' }),
      null,
    );
    expect(principal.distributorName).toBeNull();
  });

  it('passes the logo and the invite choice through', () => {
    const logo = { contentType: 'image/webp', data: 'AAAA' } as const;
    const payload = toCreateCompanyPayload(valid({ credentialMode: 'invite' }), logo);
    expect(payload.logo).toEqual(logo);
    expect(payload.credentialMode).toBe('invite');
  });

  it('refuses invalid values', () => {
    expect(() => toCreateCompanyPayload(emptyWizardValues(), null)).toThrow();
    expect(() => toCreateCompanyPayload(valid({ mode: 'direct' }), null)).toThrow();
  });
});

describe('loginDetailsText', () => {
  const result: CreatedCompany = {
    companyId: 'c1',
    companyName: 'Acme',
    mode: 'principal',
    plan: 'standard',
    ownerUid: 'u1',
    ownerEmail: 'nimal@acme.lk',
    ownerName: 'Nimal',
    credentialMode: 'password',
    temporaryPassword: 'Abc-123-xyz',
    inviteQueued: false,
    inviteLink: null,
    defaultStoreId: 's1',
    selfDistributorName: null,
    logoSaved: null,
  };

  it('lists the company, the login and the temporary password', () => {
    const text = loginDetailsText(result, 'https://app.example/login');
    expect(text).toContain('Company: Acme');
    expect(text).toContain('Company ID: c1');
    expect(text).toContain('Sign in at: https://app.example/login');
    expect(text).toContain('Login: nimal@acme.lk');
    expect(text).toContain('Temporary password: Abc-123-xyz');
  });

  it('gives the invite link instead of a password', () => {
    const text = loginDetailsText(
      {
        ...result,
        credentialMode: 'invite',
        temporaryPassword: null,
        inviteLink: 'https://x/reset',
      },
      'https://app.example/login',
    );
    expect(text).not.toContain('Temporary password');
    expect(text).toContain('https://x/reset');
  });
});

describe('company rows', () => {
  const raw = {
    name: 'Acme',
    legalName: 'Acme Ltd',
    mode: 'direct',
    plan: 'pro',
    status: 'suspended',
    statusReason: 'Unpaid',
    ownerUid: 'u1',
    ownerEmail: 'o@acme.lk',
    ownerName: 'Owner',
    invoicePrefix: 'ACME',
    timezone: 'Asia/Colombo',
    createdAt: new Date('2026-12-01T05:00:00Z'),
  };

  it('are read tolerantly', () => {
    const company = parsePlatformCompany('c1', raw);
    expect(company).toMatchObject({
      id: 'c1',
      mode: 'direct',
      plan: 'pro',
      status: 'suspended',
      ownerEmail: 'o@acme.lk',
      distributors: null,
    });
    expect(company.createdAt).toEqual(new Date('2026-12-01T05:00:00Z'));
    expect(parsePlatformCompany('x', null)).toMatchObject({
      name: '',
      mode: 'principal',
      plan: 'standard',
      status: 'active',
      timezone: 'Asia/Colombo',
    });
    expect(parsePlatformCompany('x', { plan: 'gold', status: 'weird' })).toMatchObject({
      plan: 'standard',
      status: 'active',
    });
  });

  it('get their counts from companyStats', () => {
    expect(parseCompanyCounts({ distributors: 3, reps: 12, invoices: 450 })).toEqual({
      distributors: 3,
      reps: 12,
      invoices: 450,
    });
    expect(parseCompanyCounts({ distributors: -4, reps: 1.5 })).toEqual({
      distributors: 0,
      reps: 0,
      invoices: 0,
    });
    expect(parseCompanyCounts(undefined)).toBeNull();

    const rows = withCounts(
      [parsePlatformCompany('c1', raw), parsePlatformCompany('c2', raw)],
      new Map([['c1', { distributors: 2, reps: 5, invoices: 9 }]]),
    );
    expect(rows[0]).toMatchObject({ distributors: 2, reps: 5, invoices: 9 });
    expect(rows[1]).toMatchObject({ distributors: null, reps: null, invoices: null });
  });

  it('are filtered by mode, plan and status', () => {
    const base = parsePlatformCompany('a', {
      ...raw,
      status: 'active',
      mode: 'principal',
      plan: 'starter',
    });
    const rows: PlatformCompany[] = [
      base,
      { ...base, id: 'b', mode: 'direct' },
      { ...base, id: 'c', plan: 'pro' },
      { ...base, id: 'd', status: 'suspended' },
    ];
    const ids = (filters: Partial<typeof NO_FILTERS>) =>
      filterCompanies(rows, { ...NO_FILTERS, ...filters }).map((row) => row.id);
    expect(ids({})).toEqual(['a', 'b', 'c', 'd']);
    expect(ids({ mode: 'direct' })).toEqual(['b']);
    expect(ids({ plan: 'pro' })).toEqual(['c']);
    expect(ids({ status: 'suspended' })).toEqual(['d']);
    expect(ids({ mode: 'principal', status: 'active' })).toEqual(['a', 'c']);
  });
});

describe('audit entries', () => {
  it('are read with only plain detail values', () => {
    const entry = parseAuditEntry('e1', {
      at: new Date('2026-12-02T10:00:00Z'),
      what: 'company.plan',
      companyId: 'c1',
      actorUid: 'u1',
      actorEmail: 'admin@x.lk',
      detail: { from: 'standard', to: 'pro', nested: { a: 1 }, count: 3 },
    });
    expect(entry.detail).toEqual({ from: 'standard', to: 'pro', count: 3 });
    expect(entry.companyId).toBe('c1');
    expect(parseAuditEntry('e2', { companyId: '' }).companyId).toBeNull();
  });

  it('are labelled, and unknown events show their name', () => {
    expect(auditLabel('company.suspend')).toBe('Company suspended');
    expect(auditLabel('something.new')).toBe('something.new');
  });

  it('show their details as text', () => {
    expect(auditDetailText({ from: 'standard', to: 'pro', reason: '', gone: null })).toBe(
      'from: standard · to: pro',
    );
  });
});

describe('platform users', () => {
  it('are read with safe defaults', () => {
    expect(
      parsePlatformUser('u1', { email: 'a@b.lk', displayName: 'A', active: false }),
    ).toMatchObject({
      uid: 'u1',
      active: false,
    });
    expect(parsePlatformUser('u2', {}).active).toBe(true);
  });
});

describe('the small forms', () => {
  it('check the platform user form', () => {
    expect(platformUserSchema.safeParse({ displayName: 'Jo', email: 'jo@x.lk' }).success).toBe(
      true,
    );
    const bad = platformUserSchema.safeParse({ displayName: '', email: 'nope' });
    expect(bad.success).toBe(false);
  });

  it('check the plan and the company switcher', () => {
    expect(planSchema.safeParse({ plan: 'pro' }).success).toBe(true);
    expect(planSchema.safeParse({ plan: 'gold' }).success).toBe(false);
    expect(switchCompanySchema.safeParse({ companyId: '' }).success).toBe(false);
    expect(switchCompanySchema.safeParse({ companyId: 'c1' }).success).toBe(true);
  });
});

describe('support helpers', () => {
  it('know the whitelisted collections', () => {
    expect(isSupportCollection('orders')).toBe(true);
    expect(isSupportCollection('counters')).toBe(false);
    expect(isSupportCollection(undefined)).toBe(false);
  });

  it('pick preferred columns first, then the most common plain fields', () => {
    const docs = [
      { id: '1', data: { name: 'A', zeta: 1, alpha: 2, nested: { a: 1 }, active: true } },
      { id: '2', data: { name: 'B', zeta: 3, extra: 'x' } },
    ];
    expect(supportColumns(docs)).toEqual(['name', 'active', 'zeta', 'alpha', 'extra']);
    expect(supportColumns([])).toEqual([]);
  });

  it('never use more than seven columns', () => {
    const data = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`f${i}`, i]));
    expect(supportColumns([{ id: '1', data }])).toHaveLength(7);
  });

  it('show cells as text', () => {
    expect(cellText(null)).toBe('');
    expect(cellText(12)).toBe('12');
    expect(cellText(false)).toBe('false');
    expect(cellText('hello')).toBe('hello');
    expect(cellText([1, 2, 3])).toBe('[3]');
    expect(cellText({ a: 1 })).toBe('{…}');
    expect(cellText('2026-12-02T10:00:00.000Z')).toBe('02 Dec 2026, 15:30');
  });

  it('read the support callable’s documents defensively', () => {
    expect(parseSupportDocs([{ id: 'a', data: { x: 1 } }, { nope: 1 }, 5, { id: 'b' }])).toEqual([
      { id: 'a', data: { x: 1 } },
      { id: 'b', data: {} },
    ]);
    expect(parseSupportDocs('x')).toEqual([]);
  });
});
