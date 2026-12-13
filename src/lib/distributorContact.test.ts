import { describe, expect, it } from 'vitest';
import {
  CONTACT_KEYS,
  contactChanges,
  contactSchema,
  parseDistributor,
  toContactFields,
  toContactValues,
} from './distributors';

const valid = {
  phone: '0771234567',
  smsNumber: '',
  email: 'owner@example.com',
  address: '12 Temple Road, Kandy',
  notes: 'Closed on poya days',
};

describe('contactSchema', () => {
  it('accepts a full set of contact details, with a blank SMS number', () => {
    expect(contactSchema.safeParse(valid).success).toBe(true);
  });

  it('keeps the 07XXXXXXXX rule on the phone and the SMS number', () => {
    for (const bad of ['12345', '+94771234567', '0661234567', '077 123']) {
      expect(contactSchema.safeParse({ ...valid, phone: bad }).success).toBe(false);
      expect(contactSchema.safeParse({ ...valid, smsNumber: bad }).success).toBe(false);
    }
    expect(contactSchema.safeParse({ ...valid, smsNumber: '076 123 4567' }).success).toBe(true);
  });

  it('requires a phone and rejects a bad email or over-long notes', () => {
    expect(contactSchema.safeParse({ ...valid, phone: '' }).success).toBe(false);
    expect(contactSchema.safeParse({ ...valid, email: 'nope' }).success).toBe(false);
    expect(contactSchema.safeParse({ ...valid, notes: 'x'.repeat(1001) }).success).toBe(false);
  });

  it('knows no field other than the five a distributor may write', () => {
    expect([...CONTACT_KEYS].sort()).toEqual(['address', 'email', 'notes', 'phone', 'smsNumber']);
    const parsed = contactSchema.parse({ ...valid, creditLimit: 5, balance: 9, code: 'X' });
    expect(Object.keys(parsed).sort()).toEqual([...CONTACT_KEYS].sort());
  });
});

describe('contact fields', () => {
  it('stores E.164 phones and lets a blank SMS number follow the phone', () => {
    expect(toContactFields(valid)).toEqual({
      phone: '+94771234567',
      smsNumber: '+94771234567',
      email: 'owner@example.com',
      address: '12 Temple Road, Kandy',
      notes: 'Closed on poya days',
    });
    expect(toContactFields({ ...valid, smsNumber: '0761112223' }).smsNumber).toBe('+94761112223');
  });

  it('round-trips through the form values', () => {
    const stored = toContactFields(valid);
    expect(toContactValues(stored).phone).toBe('0771234567');
    expect(toContactFields(toContactValues(stored))).toEqual(stored);
  });

  it('lists only what changed for the audit entry', () => {
    const before = parseDistributor('d1', { ...toContactFields(valid), balance: 5 });
    const after = { ...toContactFields(valid), phone: '+94779999999', smsNumber: '+94779999999' };
    const changes = contactChanges(before, after);
    expect(changes.new).toEqual({ phone: '+94779999999', smsNumber: '+94779999999' });
    expect(changes.old).toEqual({ phone: '+94771234567', smsNumber: '+94771234567' });
    expect(contactChanges(before, toContactFields(valid)).new).toEqual({});
  });
});
