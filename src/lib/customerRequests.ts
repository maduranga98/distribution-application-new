/**
 * Customer requests: new shops a rep adds in the field. A request waits in
 * the approval queue (status pending_approval) until the distributor or a
 * manager approves it (which creates the customer, optionally after edits) or
 * rejects it with a reason.
 *
 * The rep app writes the request; its shop details live in `draft` and may be
 * incomplete (for example, no code yet), so approval always validates them.
 */

import { z } from 'zod';
import {
  emptyCustomerValues,
  isCustomerType,
  toLocalPhone,
  type CustomerFormValues,
} from './customers';
import { isRecord, readDate, readInt, readText } from './readers';

export const REQUEST_STATUSES = ['pending_approval', 'approved', 'rejected'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const REJECT_REASON_MAX = 300;

export type CustomerRequest = {
  id: string;
  status: RequestStatus;
  distributorId: string;
  repId: string;
  repName: string;
  /** The shop as the rep entered it, as form values (blank where the rep left it out). */
  draft: CustomerFormValues;
  rejectReason: string;
  /** The customer an approval created. */
  customerId: string;
  createdAt: Date | null;
  reviewedAt: Date | null;
};

function isStatus(value: unknown): value is RequestStatus {
  return typeof value === 'string' && (REQUEST_STATUSES as readonly string[]).includes(value);
}

function readNumberText(source: Record<string, unknown>, key: string): string {
  const value = source[key];
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
}

/** The draft map of a request document as form values, tolerant of missing fields. */
export function parseDraft(raw: unknown, defaults: { creditDays: number }): CustomerFormValues {
  const draft = isRecord(raw) ? raw : {};
  const base = emptyCustomerValues(defaults);
  const phones = Array.isArray(draft.phones)
    ? draft.phones.filter((item): item is string => typeof item === 'string')
    : [readText(draft, 'phone')];
  const type = draft.customerType;
  return {
    ...base,
    code: readText(draft, 'code').toUpperCase(),
    name: readText(draft, 'name'),
    ownerName: readText(draft, 'ownerName'),
    phone: toLocalPhone(phones[0] ?? ''),
    phone2: toLocalPhone(phones[1] ?? ''),
    address: readText(draft, 'address'),
    area: readText(draft, 'area'),
    latitude: readNumberText(draft, 'latitude'),
    longitude: readNumberText(draft, 'longitude'),
    routeId: readText(draft, 'routeId'),
    repId: readText(draft, 'repId'),
    priceListId: readText(draft, 'priceListId'),
    creditLimit: readInt(draft, 'creditLimit', 0),
    creditDays: readInt(draft, 'creditDays', defaults.creditDays),
    customerType: isCustomerType(type) ? type : base.customerType,
    notes: readText(draft, 'notes'),
    active: true,
  };
}

export function parseCustomerRequest(
  id: string,
  raw: unknown,
  defaults: { creditDays: number },
): CustomerRequest {
  const data = isRecord(raw) ? raw : {};
  const draft = parseDraft(data.draft, defaults);
  const repId = readText(data, 'repId');
  return {
    id,
    status: isStatus(data.status) ? data.status : 'pending_approval',
    distributorId: readText(data, 'distributorId'),
    repId,
    repName: readText(data, 'repName'),
    // A request made by a rep is assigned to that rep unless the draft says otherwise.
    draft: draft.repId === '' ? { ...draft, repId } : draft,
    rejectReason: readText(data, 'rejectReason'),
    customerId: readText(data, 'customerId'),
    createdAt: readDate(data, 'createdAt'),
    reviewedAt: readDate(data, 'reviewedAt'),
  };
}

/** Oldest first, so the queue is worked in the order shops were requested. */
export function sortQueue(requests: readonly CustomerRequest[]): CustomerRequest[] {
  return [...requests].sort(
    (a, b) =>
      (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0) || a.id.localeCompare(b.id),
  );
}

export const rejectSchema = z.object({
  reason: z
    .string({ error: 'customers.error.required' })
    .trim()
    .min(3, { error: 'customers.requests.error.reason' })
    .max(REJECT_REASON_MAX, { error: 'customers.error.tooLong' }),
});
export type RejectValues = z.infer<typeof rejectSchema>;
