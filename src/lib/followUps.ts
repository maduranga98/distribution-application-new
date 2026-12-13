/**
 * Follow-ups on a shop's balance: a call, a visit or a promise to pay. A
 * client creates and updates them within its distributor; checkCreditRisk sets
 * a promise to 'broken' when its date passes with the balance not reduced.
 * Dates are YYYY-MM-DD in Colombo; money is integer LKR cents.
 */

import type { MessageKey } from './i18n';
import { isRecord, readDate, readText } from './readers';

export const FOLLOW_UP_TYPES = ['call', 'visit', 'promise'] as const;
export type FollowUpType = (typeof FOLLOW_UP_TYPES)[number];

export const FOLLOW_UP_STATUSES = ['open', 'done', 'broken'] as const;
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];

export const FOLLOW_UP_TYPE_KEYS: Record<FollowUpType, MessageKey> = {
  call: 'followUps.type.call',
  visit: 'followUps.type.visit',
  promise: 'followUps.type.promise',
};

export const FOLLOW_UP_STATUS_KEYS: Record<FollowUpStatus, MessageKey> = {
  open: 'followUps.status.open',
  done: 'followUps.status.done',
  broken: 'followUps.status.broken',
};

export type FollowUp = {
  id: string;
  distributorId: string;
  customerId: string;
  type: FollowUpType;
  /** YYYY-MM-DD the follow-up is for. */
  dueDate: string;
  promisedAmount: number | null;
  promisedDate: string;
  /** The shop's balance when a promise was logged; checkCreditRisk compares against it. */
  balanceAtPromise: number | null;
  status: FollowUpStatus;
  note: string;
  createdBy: string;
  createdAt: Date | null;
};

function isType(value: unknown): value is FollowUpType {
  return typeof value === 'string' && (FOLLOW_UP_TYPES as readonly string[]).includes(value);
}

function isStatus(value: unknown): value is FollowUpStatus {
  return typeof value === 'string' && (FOLLOW_UP_STATUSES as readonly string[]).includes(value);
}

export function parseFollowUp(id: string, raw: unknown): FollowUp {
  const data = isRecord(raw) ? raw : {};
  const amount = data.promisedAmount;
  const balance = data.balanceAtPromise;
  return {
    id,
    distributorId: readText(data, 'distributorId'),
    customerId: readText(data, 'customerId'),
    type: isType(data.type) ? data.type : 'call',
    dueDate: readText(data, 'dueDate'),
    promisedAmount: typeof amount === 'number' && Number.isSafeInteger(amount) ? amount : null,
    promisedDate: readText(data, 'promisedDate'),
    balanceAtPromise: typeof balance === 'number' && Number.isSafeInteger(balance) ? balance : null,
    status: isStatus(data.status) ? data.status : 'open',
    note: readText(data, 'note'),
    createdBy: readText(data, 'createdBy'),
    createdAt: readDate(data, 'createdAt'),
  };
}

const byDueDate = (a: FollowUp, b: FollowUp): number =>
  a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id);

/** Open follow-ups due on or before `today`, oldest first: what to do today. */
export function dueToday(rows: readonly FollowUp[], today: string): FollowUp[] {
  return rows.filter((row) => row.status === 'open' && row.dueDate <= today).sort(byDueDate);
}

/** Open promises to pay: the 'Has open promise' filter. */
export function openPromises(rows: readonly FollowUp[]): FollowUp[] {
  return rows.filter((row) => row.type === 'promise' && row.status === 'open');
}

export function brokenPromises(rows: readonly FollowUp[]): FollowUp[] {
  return rows.filter((row) => row.type === 'promise' && row.status === 'broken').sort(byDueDate);
}

/** The ids of shops with at least one open promise. */
export function customersWithOpenPromise(rows: readonly FollowUp[]): Set<string> {
  return new Set(openPromises(rows).map((row) => row.customerId));
}

export type FollowUpDraft = {
  type: FollowUpType;
  dueDate: string;
  note: string;
  /** Cents; promises only. */
  promisedAmount: number | null;
  promisedDate: string;
};

export type DraftError = 'dueDate' | 'promisedDate' | 'promisedAmount' | 'note';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** What is wrong with a draft, or an empty list. */
export function validateDraft(draft: FollowUpDraft): DraftError[] {
  const errors: DraftError[] = [];
  if (!DATE.test(draft.dueDate)) errors.push('dueDate');
  if (draft.note.length > 500) errors.push('note');
  if (draft.type === 'promise') {
    if (!DATE.test(draft.promisedDate)) errors.push('promisedDate');
    if (
      draft.promisedAmount !== null &&
      (!Number.isSafeInteger(draft.promisedAmount) || draft.promisedAmount < 1)
    ) {
      errors.push('promisedAmount');
    }
  }
  return errors;
}

/**
 * The fields a new follow-up is stored with. A promise records the shop's
 * balance now, which the daily check compares against once its date passes.
 */
export function toStoredFollowUp(
  draft: FollowUpDraft,
  context: { distributorId: string; customerId: string; balance: number },
): Record<string, string | number> {
  const base: Record<string, string | number> = {
    distributorId: context.distributorId,
    customerId: context.customerId,
    type: draft.type,
    dueDate: draft.dueDate,
    status: 'open',
    note: draft.note.trim(),
  };
  if (draft.type !== 'promise') return base;
  return {
    ...base,
    promisedDate: draft.promisedDate,
    balanceAtPromise: context.balance,
    ...(draft.promisedAmount !== null ? { promisedAmount: draft.promisedAmount } : {}),
  };
}
