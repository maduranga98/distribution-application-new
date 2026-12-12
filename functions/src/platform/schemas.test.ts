import { describe, expect, it } from 'vitest';
import { createCompanySchema } from '../auth/schemas';
import {
  availabilitySchema,
  createPlatformUserSchema,
  setCompanyPlanSchema,
  setCompanyStatusSchema,
  setPlatformUserActiveSchema,
  supportReadSchema,
} from './schemas';

const minimal = {
  name: 'Acme Foods',
  mode: 'principal',
  invoicePrefix: 'acme',
  ownerName: 'Nimal Perera',
  ownerEmail: 'Nimal@Acme.lk',
};

describe('createCompanySchema', () => {
  it('fills in the defaults the wizard shows', () => {
    const parsed = createCompanySchema.parse(minimal);
    expect(parsed).toMatchObject({
      invoicePrefix: 'ACME',
      ownerEmail: 'nimal@acme.lk',
      plan: 'standard',
      timezone: 'Asia/Colombo',
      vatRate: 18,
      defaultPaymentTermsDays: 30,
      smsEnabled: false,
      credentialMode: 'password',
      legalName: '',
      phone: '',
      email: '',
      address: '',
      vatRegNo: '',
      logo: null,
      distributorName: null,
    });
  });

  it('accepts everything the wizard sends', () => {
    const parsed = createCompanySchema.parse({
      ...minimal,
      legalName: 'Acme Foods Private Limited',
      phone: '+94 11 234 5678',
      email: 'Hello@Acme.lk',
      address: '12 Galle Road',
      vatRegNo: '123456789-7000',
      plan: 'pro',
      timezone: 'Asia/Kolkata',
      vatRate: 15,
      defaultPaymentTermsDays: 45,
      smsEnabled: true,
      mode: 'direct',
      distributorName: 'Acme Direct',
      credentialMode: 'invite',
      logo: { contentType: 'image/webp', data: 'AAAA' },
    });
    expect(parsed).toMatchObject({
      email: 'hello@acme.lk',
      plan: 'pro',
      vatRate: 15,
      smsEnabled: true,
      distributorName: 'Acme Direct',
      credentialMode: 'invite',
    });
  });

  it('rejects a bad time zone, VAT, terms, phone, email, logo type and plan', () => {
    const bad = (extra: Record<string, unknown>) =>
      createCompanySchema.safeParse({ ...minimal, ...extra }).success;
    expect(bad({ timezone: 'Mars/Olympus' })).toBe(false);
    expect(bad({ vatRate: 18.5 })).toBe(false);
    expect(bad({ vatRate: 101 })).toBe(false);
    expect(bad({ defaultPaymentTermsDays: -1 })).toBe(false);
    expect(bad({ defaultPaymentTermsDays: 366 })).toBe(false);
    expect(bad({ phone: 'call me' })).toBe(false);
    expect(bad({ email: 'nope' })).toBe(false);
    expect(bad({ logo: { contentType: 'image/gif', data: 'AAAA' } })).toBe(false);
    expect(bad({ logo: { contentType: 'image/png', data: 'not base64!' } })).toBe(false);
    expect(bad({ plan: 'gold' })).toBe(false);
    expect(bad({ credentialMode: 'sms' })).toBe(false);
    expect(bad({ mode: 'other' })).toBe(false);
    expect(bad({ ownerEmail: 'nope' })).toBe(false);
  });

  it('allows the old minimal payload', () => {
    expect(createCompanySchema.safeParse(minimal).success).toBe(true);
  });
});

describe('the other platform schemas', () => {
  it('check an availability query', () => {
    expect(availabilitySchema.safeParse({ name: 'Acme' }).success).toBe(true);
    expect(availabilitySchema.safeParse({ ownerEmail: 'A@B.LK' }).data).toEqual({
      ownerEmail: 'a@b.lk',
    });
    expect(availabilitySchema.safeParse({ ownerEmail: 'nope' }).success).toBe(false);
  });

  it('check a status change', () => {
    expect(setCompanyStatusSchema.parse({ companyId: 'c1', status: 'suspended' })).toEqual({
      companyId: 'c1',
      status: 'suspended',
      reason: '',
    });
    expect(setCompanyStatusSchema.safeParse({ companyId: 'c1', status: 'deleted' }).success).toBe(
      false,
    );
    expect(setCompanyStatusSchema.safeParse({ companyId: 'a/b', status: 'active' }).success).toBe(
      false,
    );
    expect(setCompanyStatusSchema.safeParse({ status: 'active' }).success).toBe(false);
  });

  it('check a plan change', () => {
    expect(setCompanyPlanSchema.safeParse({ companyId: 'c1', plan: 'pro' }).success).toBe(true);
    expect(setCompanyPlanSchema.safeParse({ companyId: 'c1', plan: 'gold' }).success).toBe(false);
  });

  it('limit support reads to the whitelist and a page size', () => {
    expect(supportReadSchema.parse({ companyId: 'c1', target: 'company' }).limit).toBe(50);
    expect(
      supportReadSchema.safeParse({ companyId: 'c1', target: 'orders', limit: 100 }).success,
    ).toBe(true);
    expect(
      supportReadSchema.safeParse({ companyId: 'c1', target: 'orders', limit: 101 }).success,
    ).toBe(false);
    for (const target of ['counters', 'statsTotals', 'mail', '../x', 'users/abc/secrets']) {
      expect(supportReadSchema.safeParse({ companyId: 'c1', target }).success).toBe(false);
    }
  });

  it('check platform user calls', () => {
    expect(createPlatformUserSchema.safeParse({ email: 'A@B.lk', displayName: 'Ab' }).data).toEqual(
      {
        email: 'a@b.lk',
        displayName: 'Ab',
      },
    );
    expect(createPlatformUserSchema.safeParse({ email: 'x', displayName: 'Ab' }).success).toBe(
      false,
    );
    expect(setPlatformUserActiveSchema.safeParse({ uid: 'u1', active: false }).success).toBe(true);
    expect(setPlatformUserActiveSchema.safeParse({ uid: 'u1' }).success).toBe(false);
  });
});
