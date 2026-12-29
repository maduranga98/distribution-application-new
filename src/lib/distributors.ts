/**
 * Distributors: types, validation, phone handling, reading documents, audit
 * diffs, duplicate detection and the rules that block deactivation.
 *
 * Money is integer LKR cents; percentages are whole numbers. Error messages in
 * the schema are message keys, translated at display. The derived `balance` is
 * written only by Cloud Functions and is read-only here.
 */

import { z } from 'zod';
import { readBool, readDate, readInt, readText, isRecord } from './readers';
import { isSignInName } from './signInName';
import { diffValues, type Scalar, type ValueChanges } from './settings';

/** Order statuses that no longer count as open. Keep in step with advanceOrder. */
export const CLOSED_ORDER_STATUSES = ['grn_approved', 'cancelled', 'rejected'] as const;

/** Highest credit limit accepted: Rs. 1,000,000,000.00 in cents. */
export const MAX_CREDIT_LIMIT_CENTS = 100_000_000_000;

const CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{1,19}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ------------------------------------------------------------------ phones

/**
 * Sri Lankan mobile number to +947XXXXXXXX, or null when it is not valid.
 * Strict input is 07XXXXXXXX (spaces, dashes and brackets are ignored). With
 * `lenient`, +947XXXXXXXX, 947XXXXXXXX and 7XXXXXXXX (a spreadsheet that
 * dropped the leading zero) are accepted too.
 */
export function parseLkMobile(input: string, lenient = false): string | null {
  const compact = input.trim().replace(/[\s()-]/g, '');
  let national: string | null = null;
  if (/^07\d{8}$/.test(compact)) {
    national = compact.slice(1);
  } else if (lenient) {
    if (/^\+947\d{8}$/.test(compact)) national = compact.slice(3);
    else if (/^947\d{8}$/.test(compact)) national = compact.slice(2);
    else if (/^7\d{8}$/.test(compact)) national = compact;
  }
  return national ? `+94${national}` : null;
}

/** +947XXXXXXXX shown the way people type it, 07XXXXXXXX. Other text is returned as is. */
export function toLocalMobile(stored: string): string {
  return /^\+947\d{8}$/.test(stored) ? `0${stored.slice(3)}` : stored;
}

// ------------------------------------------------------------------ schema

const requiredText = (max: number) =>
  z
    .string({ error: 'distributors.error.required' })
    .trim()
    .min(1, { error: 'distributors.error.required' })
    .max(max, { error: 'distributors.error.tooLong' });

const optionalText = (max: number) =>
  z
    .string({ error: 'distributors.error.required' })
    .trim()
    .max(max, { error: 'distributors.error.tooLong' });

const wholeNumber = (min: number, max: number, rangeError: string) =>
  z
    .number({ error: 'distributors.error.number' })
    .int({ error: 'distributors.error.integer' })
    .min(min, { error: rangeError })
    .max(max, { error: rangeError });

const mobile = z
  .string({ error: 'distributors.error.required' })
  .trim()
  .refine((value) => parseLkMobile(value) !== null, { error: 'distributors.error.phone' });

export const distributorSchema = z.object({
  code: z
    .string({ error: 'distributors.error.required' })
    .trim()
    .toUpperCase()
    .regex(CODE_PATTERN, { error: 'distributors.error.code' }),
  name: requiredText(120),
  ownerName: requiredText(120),
  phone: mobile,
  /** Blank means the SMS number is the phone number. */
  smsNumber: z
    .string({ error: 'distributors.error.required' })
    .trim()
    .refine((value) => value === '' || parseLkMobile(value) !== null, {
      error: 'distributors.error.phone',
    }),
  email: optionalText(120).refine((value) => value === '' || EMAIL_PATTERN.test(value), {
    error: 'distributors.error.email',
  }),
  address: optionalText(300),
  area: optionalText(80),
  vatNumber: optionalText(40),
  /** Integer LKR cents. 0 means no limit is set. */
  creditLimit: wholeNumber(0, MAX_CREDIT_LIMIT_CENTS, 'distributors.error.creditLimit'),
  tradeDiscountPercent: wholeNumber(0, 100, 'distributors.error.percent'),
  paymentTermsDays: wholeNumber(0, 365, 'distributors.error.days'),
  notes: optionalText(1000),
  active: z.boolean(),
});

/**
 * What a distributor may change on its own document: phone, SMS number, email,
 * address and notes. Same field rules as distributorSchema; keep in step with the
 * hasOnly list in the distributors update rule in firestore.rules.
 */
export const contactSchema = distributorSchema.pick({
  phone: true,
  smsNumber: true,
  email: true,
  address: true,
  notes: true,
});
export type ContactFormValues = z.infer<typeof contactSchema>;

/** The stored keys a distributor can write on itself, in the order the form shows them. */
export const CONTACT_KEYS = ['phone', 'smsNumber', 'email', 'address', 'notes'] as const;
export type ContactFields = Pick<StoredFields, (typeof CONTACT_KEYS)[number]>;

/** What the form edits: phone numbers in the local 07XXXXXXXX format. */
export type DistributorFormValues = z.infer<typeof distributorSchema>;

export function emptyDistributorValues(paymentTermsDays: number): DistributorFormValues {
  return {
    code: '',
    name: '',
    ownerName: '',
    phone: '',
    smsNumber: '',
    email: '',
    address: '',
    area: '',
    vatNumber: '',
    creditLimit: 0,
    tradeDiscountPercent: 0,
    paymentTermsDays,
    notes: '',
    active: true,
  };
}

// ------------------------------------------------------------------ login

/** The form for creating a distributor's sign-in. */
export const loginSchema = z.object({
  displayName: z
    .string({ error: 'distributors.login.invalidName' })
    .trim()
    .min(2, { error: 'distributors.login.invalidName' })
    .max(120, { error: 'distributors.login.invalidName' }),
  /** A username or an email: what the person will sign in with. */
  email: z
    .string({ error: 'distributors.login.invalidEmail' })
    .trim()
    .max(120, { error: 'distributors.login.invalidEmail' })
    .refine(isSignInName, { error: 'distributors.login.invalidEmail' }),
  /** Blank, or a mobile number as 07XXXXXXXX. */
  phone: z
    .string({ error: 'distributors.error.phone' })
    .trim()
    .refine((value) => value === '' || parseLkMobile(value) !== null, {
      error: 'distributors.error.phone',
    }),
});
export type LoginFormValues = z.infer<typeof loginSchema>;

// ----------------------------------------------------------- stored shape

/** The fields written to companies/{companyId}/distributors/{id}. Phones are +947XXXXXXXX. */
export type StoredFields = {
  code: string;
  name: string;
  ownerName: string;
  phone: string;
  smsNumber: string;
  email: string;
  address: string;
  area: string;
  vatNumber: string;
  creditLimit: number;
  tradeDiscountPercent: number;
  paymentTermsDays: number;
  notes: string;
  active: boolean;
};

export type Distributor = StoredFields & {
  id: string;
  /** Outstanding balance in cents. Derived and written by Cloud Functions only. */
  balance: number;
  /** Set by the SMS service when a message could not be sent to this number; blank when fine. */
  smsNumberError: string;
  createdAt: Date | null;
  updatedAt: Date | null;
};

/** Validated contact values to stored fields (E.164 phones, SMS number defaulting to the phone). */
export function toContactFields(values: ContactFormValues): ContactFields {
  const phone = parseLkMobile(values.phone) ?? values.phone;
  const sms =
    values.smsNumber === '' ? phone : (parseLkMobile(values.smsNumber) ?? values.smsNumber);
  return {
    phone,
    smsNumber: sms,
    email: values.email.trim(),
    address: values.address.trim(),
    notes: values.notes.trim(),
  };
}

/** A stored distributor's contact details as form values (phones back in 07XXXXXXXX). */
export function toContactValues(distributor: ContactFields): ContactFormValues {
  return {
    phone: toLocalMobile(distributor.phone),
    smsNumber: toLocalMobile(distributor.smsNumber),
    email: distributor.email,
    address: distributor.address,
    notes: distributor.notes,
  };
}

/** Old and new values of only the contact fields that changed, for the audit log. */
export function contactChanges(before: ContactFields, after: ContactFields): ValueChanges {
  return diffValues({ ...before }, { ...after });
}

/** Validated form values to the stored shape (E.164 phones, SMS number defaulting to the phone). */
export function toStoredFields(values: DistributorFormValues): StoredFields {
  const phone = parseLkMobile(values.phone) ?? values.phone;
  const sms =
    values.smsNumber === '' ? phone : (parseLkMobile(values.smsNumber) ?? values.smsNumber);
  return {
    code: values.code.trim().toUpperCase(),
    name: values.name.trim(),
    ownerName: values.ownerName.trim(),
    phone,
    smsNumber: sms,
    email: values.email.trim(),
    address: values.address.trim(),
    area: values.area.trim(),
    vatNumber: values.vatNumber.trim(),
    creditLimit: values.creditLimit,
    tradeDiscountPercent: values.tradeDiscountPercent,
    paymentTermsDays: values.paymentTermsDays,
    notes: values.notes.trim(),
    active: values.active,
  };
}

/** A stored distributor as form values (phones back in 07XXXXXXXX). */
export function toFormValues(distributor: StoredFields): DistributorFormValues {
  return {
    code: distributor.code,
    name: distributor.name,
    ownerName: distributor.ownerName,
    phone: toLocalMobile(distributor.phone),
    smsNumber: toLocalMobile(distributor.smsNumber),
    email: distributor.email,
    address: distributor.address,
    area: distributor.area,
    vatNumber: distributor.vatNumber,
    creditLimit: distributor.creditLimit,
    tradeDiscountPercent: distributor.tradeDiscountPercent,
    paymentTermsDays: distributor.paymentTermsDays,
    notes: distributor.notes,
    active: distributor.active,
  };
}

/** Just the stored fields of a distributor (drops id, balance and timestamps). */
export function storedFieldsOf(distributor: Distributor): StoredFields {
  return {
    code: distributor.code,
    name: distributor.name,
    ownerName: distributor.ownerName,
    phone: distributor.phone,
    smsNumber: distributor.smsNumber,
    email: distributor.email,
    address: distributor.address,
    area: distributor.area,
    vatNumber: distributor.vatNumber,
    creditLimit: distributor.creditLimit,
    tradeDiscountPercent: distributor.tradeDiscountPercent,
    paymentTermsDays: distributor.paymentTermsDays,
    notes: distributor.notes,
    active: distributor.active,
  };
}

/** Reads a distributor document, filling anything missing or malformed with safe defaults. */
export function parseDistributor(id: string, raw: unknown): Distributor {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    code: readText(data, 'code'),
    name: readText(data, 'name'),
    ownerName: readText(data, 'ownerName'),
    phone: readText(data, 'phone'),
    smsNumber: readText(data, 'smsNumber'),
    email: readText(data, 'email'),
    address: readText(data, 'address'),
    area: readText(data, 'area'),
    vatNumber: readText(data, 'vatNumber'),
    creditLimit: readInt(data, 'creditLimit'),
    tradeDiscountPercent: readInt(data, 'tradeDiscountPercent'),
    paymentTermsDays: readInt(data, 'paymentTermsDays'),
    notes: readText(data, 'notes'),
    active: readBool(data, 'active', true),
    balance: readInt(data, 'balance'),
    smsNumberError: readText(data, 'smsNumberError'),
    createdAt: readDate(data, 'createdAt'),
    updatedAt: readDate(data, 'updatedAt'),
  };
}

// ------------------------------------------------------------------- audit

function asScalars(fields: StoredFields): Record<string, Scalar> {
  return { ...fields };
}

/** Old and new values of only the fields that changed, for the audit log. */
export function storedChanges(before: StoredFields, after: StoredFields): ValueChanges {
  return diffValues(asScalars(before), asScalars(after));
}

/** Audit values for a new distributor: nothing before, everything after. */
export function createdValues(fields: StoredFields): ValueChanges {
  return { old: {}, new: asScalars(fields) };
}

export type DistributorAuditAction =
  'distributor.create' | 'distributor.update' | 'distributor.deactivate';

/** Which audit entry a save produces. */
export function auditAction(
  previous: StoredFields | null,
  next: StoredFields,
): DistributorAuditAction {
  if (!previous) return 'distributor.create';
  return previous.active && !next.active ? 'distributor.deactivate' : 'distributor.update';
}

// -------------------------------------------------------------- duplicates

export type Conflicts = { code: boolean; phone: boolean };

type Identity = { id: string; code: string; phone: string };

/**
 * Whether another distributor already uses this code (case-insensitive) or
 * phone number. `selfId` is the distributor being edited, which never conflicts
 * with itself.
 */
export function findConflicts(
  fields: { code: string; phone: string },
  others: readonly Identity[],
  selfId: string | null,
): Conflicts {
  const code = fields.code.trim().toUpperCase();
  return {
    code: others.some((other) => other.id !== selfId && other.code.toUpperCase() === code),
    phone: others.some((other) => other.id !== selfId && other.phone === fields.phone),
  };
}

// ------------------------------------------------------------ deactivation

export type DeactivationBlocker = { kind: 'balance'; balance: number } | { kind: 'openOrders' };

/** Why a distributor cannot be deactivated: a non-zero balance or an open order. */
export function deactivationBlockers(input: {
  balance: number;
  hasOpenOrders: boolean;
}): DeactivationBlocker[] {
  const blockers: DeactivationBlocker[] = [];
  if (input.balance !== 0) blockers.push({ kind: 'balance', balance: input.balance });
  if (input.hasOpenOrders) blockers.push({ kind: 'openOrders' });
  return blockers;
}

// ----------------------------------------------------------------- listing

export type StatusFilter = 'all' | 'active' | 'inactive';

/** Distributors matching the status and area filters (area '' means every area). */
export function filterDistributors(
  list: readonly Distributor[],
  filters: { status: StatusFilter; area: string },
): Distributor[] {
  return list.filter((item) => {
    if (filters.status === 'active' && !item.active) return false;
    if (filters.status === 'inactive' && item.active) return false;
    return filters.area === '' || item.area === filters.area;
  });
}

/** Sorted distinct non-empty areas. */
export function distinctAreas(list: readonly Distributor[]): string[] {
  return [...new Set(list.map((item) => item.area).filter((area) => area !== ''))].sort((a, b) =>
    a.localeCompare(b),
  );
}
