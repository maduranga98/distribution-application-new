/**
 * Customers (shops): types, validation, phone handling, reading documents,
 * audit diffs, local search and the rules that block deactivation.
 *
 * Money is integer LKR cents. The derived `balance` and `lastBillAt` are
 * written only by Cloud Functions and are read-only here. Error messages in the
 * schema are message keys, translated at display. A customer belongs to one
 * distributor (`distributorId`, 'self' in direct mode); the code is unique
 * within that distributor.
 */

import { z } from 'zod';
import { isDateString } from './dates';
import { parseLkMobile } from './distributors';
import { isRecord, readBool, readDate, readInt, readText } from './readers';
import { diffValues, type Scalar, type ValueChanges } from './settings';

/** Highest credit limit accepted: Rs. 1,000,000,000.00 in cents. */
export const MAX_CREDIT_LIMIT_CENTS = 100_000_000_000;

export const CUSTOMER_TYPES = [
  'retail',
  'wholesale',
  'supermarket',
  'restaurant',
  'pharmacy',
  'other',
] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

export function isCustomerType(value: unknown): value is CustomerType {
  return typeof value === 'string' && (CUSTOMER_TYPES as readonly string[]).includes(value);
}

const CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{0,19}$/;
const COORDINATE_PATTERN = /^-?\d{1,3}(\.\d{1,8})?$/;

// ------------------------------------------------------------------ phones

/**
 * A Sri Lankan mobile or landline number to +94 followed by nine digits, or
 * null when it is not valid. Strict input is 07XXXXXXXX or a landline such as
 * 0112345678 (spaces, dashes and brackets are ignored). With `lenient`,
 * +94…, 94… and a number whose leading zero a spreadsheet dropped are accepted.
 */
export function parseLkPhone(input: string, lenient = false): string | null {
  const mobile = parseLkMobile(input, lenient);
  if (mobile) return mobile;
  const compact = input.trim().replace(/[\s()-]/g, '');
  let national: string | null = null;
  if (/^0[1-689]\d{8}$/.test(compact)) {
    national = compact.slice(1);
  } else if (lenient) {
    if (/^\+94[1-689]\d{8}$/.test(compact)) national = compact.slice(3);
    else if (/^94[1-689]\d{8}$/.test(compact)) national = compact.slice(2);
    else if (/^[1-689]\d{8}$/.test(compact)) national = compact;
  }
  return national ? `+94${national}` : null;
}

/** +94XXXXXXXXX shown the way people type it (07XXXXXXXX, 011XXXXXXX). Other text is returned as is. */
export function toLocalPhone(stored: string): string {
  return /^\+94\d{9}$/.test(stored) ? `0${stored.slice(3)}` : stored;
}

// ------------------------------------------------------------------ schema

const requiredText = (max: number) =>
  z
    .string({ error: 'customers.error.required' })
    .trim()
    .min(1, { error: 'customers.error.required' })
    .max(max, { error: 'customers.error.tooLong' });

const optionalText = (max: number) =>
  z
    .string({ error: 'customers.error.required' })
    .trim()
    .max(max, { error: 'customers.error.tooLong' });

const wholeNumber = (min: number, max: number, rangeError: string) =>
  z
    .number({ error: 'customers.error.number' })
    .int({ error: 'customers.error.integer' })
    .min(min, { error: rangeError })
    .max(max, { error: rangeError });

export const customerSchema = z
  .object({
    code: z
      .string({ error: 'customers.error.required' })
      .trim()
      .toUpperCase()
      .regex(CODE_PATTERN, { error: 'customers.error.code' }),
    name: requiredText(120),
    ownerName: optionalText(120),
    phone: z
      .string({ error: 'customers.error.required' })
      .trim()
      .min(1, { error: 'customers.error.required' })
      .refine((value) => parseLkPhone(value) !== null, { error: 'customers.error.phone' }),
    phone2: z
      .string({ error: 'customers.error.required' })
      .trim()
      .refine((value) => value === '' || parseLkPhone(value) !== null, {
        error: 'customers.error.phone',
      }),
    address: optionalText(300),
    area: optionalText(80),
    /** Decimal degrees as typed; blank when not set. */
    latitude: z.string({ error: 'customers.error.coordinate' }).trim(),
    longitude: z.string({ error: 'customers.error.coordinate' }).trim(),
    routeId: z.string(),
    repId: z.string(),
    priceListId: z.string(),
    /** Integer LKR cents. 0 means no limit is set. */
    creditLimit: wholeNumber(0, MAX_CREDIT_LIMIT_CENTS, 'customers.error.creditLimit'),
    creditDays: wholeNumber(0, 365, 'customers.error.days'),
    customerType: z.enum(CUSTOMER_TYPES, { error: 'customers.error.required' }),
    notes: optionalText(1000),
    active: z.boolean(),
  })
  .superRefine((value, context) => {
    const fail = (path: 'latitude' | 'longitude', message: string) =>
      context.addIssue({ code: 'custom', path: [path], message });
    const hasLat = value.latitude !== '';
    const hasLng = value.longitude !== '';
    if (hasLat !== hasLng) {
      fail(hasLat ? 'longitude' : 'latitude', 'customers.error.coordinatePair');
    }
    if (hasLat && !isCoordinate(value.latitude, 90)) fail('latitude', 'customers.error.latitude');
    if (hasLng && !isCoordinate(value.longitude, 180)) {
      fail('longitude', 'customers.error.longitude');
    }
  });

/** What the form edits: phones in the local format, coordinates as text. */
export type CustomerFormValues = z.infer<typeof customerSchema>;

function isCoordinate(text: string, limit: number): boolean {
  return COORDINATE_PATTERN.test(text) && Math.abs(Number(text)) <= limit;
}

/** Whether values already pass the schema, so a rep's request can be approved without the form. */
export function isCompleteCustomer(values: CustomerFormValues): boolean {
  return customerSchema.safeParse(values).success;
}

export function emptyCustomerValues(defaults: { creditDays: number }): CustomerFormValues {
  return {
    code: '',
    name: '',
    ownerName: '',
    phone: '',
    phone2: '',
    address: '',
    area: '',
    latitude: '',
    longitude: '',
    routeId: '',
    repId: '',
    priceListId: '',
    creditLimit: 0,
    creditDays: defaults.creditDays,
    customerType: 'retail',
    notes: '',
    active: true,
  };
}

// --------------------------------------------------------- opening balance

/** Highest opening balance accepted: Rs. 1,000,000,000.00 in cents. */
export const MAX_OPENING_CENTS = 100_000_000_000;

/** The form that records a customer's opening balance. */
export const openingSchema = z.object({
  /** Integer cents the customer owes. */
  amount: z
    .number({ error: 'customers.error.amount' })
    .int({ error: 'customers.error.amount' })
    .min(1, { error: 'customers.error.amount' })
    .max(MAX_OPENING_CENTS, { error: 'customers.error.amount' }),
  /** The date the balance is as at, YYYY-MM-DD. */
  date: z
    .string({ error: 'customers.error.date' })
    .refine((value) => isDateString(value), { error: 'customers.error.date' }),
  note: optionalText(200),
});
export type OpeningValues = z.infer<typeof openingSchema>;

// ----------------------------------------------------------- stored shape

/** The fields a client writes to companies/{companyId}/customers/{id}. Phones are +94XXXXXXXXX. */
export type StoredFields = {
  code: string;
  name: string;
  /** Lower-cased name, the sort key of the paged customer list. */
  nameLower: string;
  ownerName: string;
  phones: string[];
  address: string;
  area: string;
  latitude: number | null;
  longitude: number | null;
  routeId: string;
  repId: string;
  priceListId: string;
  creditLimit: number;
  creditDays: number;
  customerType: CustomerType;
  notes: string;
  active: boolean;
};

export type MergedFrom = { id: string; code: string; name: string; at: string };

export type Customer = StoredFields & {
  id: string;
  /** 'self' in direct mode; empty only for malformed documents. */
  distributorId: string;
  /** Outstanding balance in cents. Derived and written by Cloud Functions only. */
  balance: number;
  /** When the latest bill was issued. Derived and written by Cloud Functions only. */
  lastBillAt: Date | null;
  /** On credit hold: no credit sales. Set only by the setCreditHold function. */
  creditHold: boolean;
  creditHoldReason: string;
  creditHoldBy: string;
  creditHoldAt: Date | null;
  /** Customers merged into this one. Their history stays on their own ids. */
  mergedFrom: MergedFrom[];
  /** Set on a customer that was merged into another: the id of the one kept. */
  mergedInto: string;
  createdAt: Date | null;
};

function readCoordinate(source: Record<string, unknown>, key: string): number | null {
  const value = source[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readPhones(source: Record<string, unknown>): string[] {
  const list = source.phones;
  if (Array.isArray(list)) {
    return list.filter((item): item is string => typeof item === 'string' && item !== '');
  }
  const single = readText(source, 'phone');
  return single === '' ? [] : [single];
}

function readMerged(source: Record<string, unknown>): MergedFrom[] {
  const list = source.mergedFrom;
  if (!Array.isArray(list)) return [];
  const merged: MergedFrom[] = [];
  for (const item of list) {
    if (!isRecord(item)) continue;
    const id = readText(item, 'id');
    if (id === '') continue;
    merged.push({
      id,
      code: readText(item, 'code'),
      name: readText(item, 'name'),
      at: readText(item, 'at'),
    });
  }
  return merged;
}

/** Reads a customer document tolerantly. */
export function parseCustomer(id: string, raw: unknown): Customer {
  const source = isRecord(raw) ? raw : {};
  const type = source.customerType;
  const name = readText(source, 'name');
  return {
    id,
    code: readText(source, 'code'),
    name,
    nameLower: readText(source, 'nameLower') || name.toLowerCase(),
    ownerName: readText(source, 'ownerName'),
    phones: readPhones(source),
    address: readText(source, 'address'),
    area: readText(source, 'area'),
    latitude: readCoordinate(source, 'latitude'),
    longitude: readCoordinate(source, 'longitude'),
    routeId: readText(source, 'routeId'),
    repId: readText(source, 'repId'),
    priceListId: readText(source, 'priceListId'),
    creditLimit: readInt(source, 'creditLimit', 0),
    creditDays: readInt(source, 'creditDays', 0),
    customerType: isCustomerType(type) ? type : 'retail',
    notes: readText(source, 'notes'),
    active: readBool(source, 'active', true),
    distributorId: readText(source, 'distributorId'),
    balance: readInt(source, 'balance', 0),
    lastBillAt: readDate(source, 'lastBillAt'),
    creditHold: readBool(source, 'creditHold', false),
    creditHoldReason: readText(source, 'creditHoldReason'),
    creditHoldBy: readText(source, 'creditHoldBy'),
    creditHoldAt: readDate(source, 'creditHoldAt'),
    mergedFrom: readMerged(source),
    mergedInto: readText(source, 'mergedInto'),
    createdAt: readDate(source, 'createdAt'),
  };
}

/** Validated form values to the stored shape (E.164-style phones, numeric coordinates). */
export function toStoredFields(values: CustomerFormValues): StoredFields {
  const phones = [values.phone, values.phone2]
    .map((phone) => phone.trim())
    .filter((phone) => phone !== '')
    .map((phone) => parseLkPhone(phone) ?? phone);
  const hasCoordinates = values.latitude.trim() !== '' && values.longitude.trim() !== '';
  const name = values.name.trim();
  return {
    code: values.code.trim().toUpperCase(),
    name,
    nameLower: name.toLowerCase(),
    ownerName: values.ownerName.trim(),
    phones: [...new Set(phones)],
    address: values.address.trim(),
    area: values.area.trim(),
    latitude: hasCoordinates ? Number(values.latitude) : null,
    longitude: hasCoordinates ? Number(values.longitude) : null,
    routeId: values.routeId,
    repId: values.repId,
    priceListId: values.priceListId,
    creditLimit: values.creditLimit,
    creditDays: values.creditDays,
    customerType: values.customerType,
    notes: values.notes.trim(),
    active: values.active,
  };
}

/** The stored fields of a customer, for diffing against new values. */
export function storedFieldsOf(customer: Customer): StoredFields {
  return {
    code: customer.code,
    name: customer.name,
    nameLower: customer.name.toLowerCase(),
    ownerName: customer.ownerName,
    phones: customer.phones,
    address: customer.address,
    area: customer.area,
    latitude: customer.latitude,
    longitude: customer.longitude,
    routeId: customer.routeId,
    repId: customer.repId,
    priceListId: customer.priceListId,
    creditLimit: customer.creditLimit,
    creditDays: customer.creditDays,
    customerType: customer.customerType,
    notes: customer.notes,
    active: customer.active,
  };
}

/** Stored fields back to form values (phones in the local format). */
export function toFormValues(stored: StoredFields): CustomerFormValues {
  const [first = '', second = ''] = stored.phones;
  return {
    code: stored.code,
    name: stored.name,
    ownerName: stored.ownerName,
    phone: toLocalPhone(first),
    phone2: toLocalPhone(second),
    address: stored.address,
    area: stored.area,
    latitude: stored.latitude === null ? '' : String(stored.latitude),
    longitude: stored.longitude === null ? '' : String(stored.longitude),
    routeId: stored.routeId,
    repId: stored.repId,
    priceListId: stored.priceListId,
    creditLimit: stored.creditLimit,
    creditDays: stored.creditDays,
    customerType: stored.customerType,
    notes: stored.notes,
    active: stored.active,
  };
}

function scalarFields(stored: StoredFields): Record<string, Scalar> {
  return {
    code: stored.code,
    name: stored.name,
    ownerName: stored.ownerName,
    phones: stored.phones.join(', '),
    address: stored.address,
    area: stored.area,
    latitude: stored.latitude ?? '',
    longitude: stored.longitude ?? '',
    routeId: stored.routeId,
    repId: stored.repId,
    priceListId: stored.priceListId,
    creditLimit: stored.creditLimit,
    creditDays: stored.creditDays,
    customerType: stored.customerType,
    notes: stored.notes,
    active: stored.active,
  };
}

/** Old and new values of only the fields that changed (the audit entry). */
export function storedChanges(before: StoredFields, after: StoredFields): ValueChanges {
  return diffValues(scalarFields(before), scalarFields(after));
}

/** Every field as a new value, for the audit entry of a created customer. */
export function createdValues(after: StoredFields): ValueChanges {
  return { old: {}, new: scalarFields(after) };
}

/** The audit action name for a save. */
export function auditAction(before: StoredFields | null, after: StoredFields): string {
  if (!before) return 'customer.create';
  if (before.active && !after.active) return 'customer.deactivate';
  if (!before.active && after.active) return 'customer.reactivate';
  return 'customer.update';
}

// ----------------------------------------------------------------- helpers

/** Another customer of the same distributor already uses the code (case-insensitive). */
export function findCodeConflict(
  code: string,
  customers: readonly Pick<Customer, 'id' | 'code'>[],
  exceptId: string | null,
): boolean {
  const wanted = code.trim().toUpperCase();
  if (wanted === '') return false;
  return customers.some((item) => item.id !== exceptId && item.code.toUpperCase() === wanted);
}

/** Whether the balance is over a credit limit that is set (0 means no limit). */
export function isOverLimit(customer: Pick<Customer, 'balance' | 'creditLimit'>): boolean {
  return customer.creditLimit > 0 && customer.balance > customer.creditLimit;
}

/** A customer with money outstanding cannot be deactivated. */
export function canDeactivate(customer: Pick<Customer, 'balance'>): boolean {
  return customer.balance === 0;
}

/** Google Maps link for a pin, or null when the customer has no coordinates. */
export function mapsUrl(latitude: number | null, longitude: number | null): string | null {
  if (latitude === null || longitude === null) return null;
  return `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
}

/** The Maps link for coordinates as typed in the form; null while they are blank or invalid. */
export function mapsUrlFromText(latitude: string, longitude: string): string | null {
  const lat = latitude.trim();
  const lng = longitude.trim();
  if (!isCoordinate(lat, 90) || !isCoordinate(lng, 180)) return null;
  return mapsUrl(Number(lat), Number(lng));
}

/**
 * The text the list's local search looks in for the phone column: each number
 * in the 07… form people type and the +94… form it is stored in.
 */
export function phoneSearchText(customer: Pick<Customer, 'phones'>): string {
  return customer.phones.map((phone) => `${toLocalPhone(phone)} ${phone}`).join(' ');
}
