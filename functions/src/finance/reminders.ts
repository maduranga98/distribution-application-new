import { type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { intOr, textOf } from '../billing/plan';
import { renderCreditReminder } from '../sms/creditReminder';
import { enqueueSms } from '../sms/enqueue';
import { normalizeLkMobile } from '../sms/phone';
import { SAFE_ID, financeRefs } from './model';

/** Most shops one request may text. */
export const MAX_REMINDERS = 200;

const schema = z.object({
  customerIds: z.array(z.string().regex(SAFE_ID)).min(1).max(MAX_REMINDERS),
  requestId: z.string().regex(/^[A-Za-z0-9_-]{8,40}$/),
});

export type SkipReason = 'not_found' | 'not_yours' | 'inactive' | 'no_balance' | 'no_number';

export type SendRemindersResult = {
  queued: number;
  /** Shops already queued by an earlier call with the same requestId. */
  alreadyQueued: number;
  skipped: { customerId: string; reason: SkipReason }[];
};

function fail(
  code: 'permission-denied' | 'invalid-argument' | 'failed-precondition',
  detail: string,
  message: string,
): HttpsError {
  return new HttpsError(code, message, { code: detail });
}

/** The first of a shop's phone numbers that is a Sri Lankan mobile, in +94 form. */
export function firstMobile(phones: unknown, phone: unknown): string | null {
  const list: unknown[] = Array.isArray(phones) ? (phones as unknown[]) : [phone];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const normalized = normalizeLkMobile(item);
    if (normalized !== null) return normalized;
  }
  return null;
}

/**
 * sendCreditReminders: texts each chosen shop what it owes, using the
 * company's credit.reminder template (settings.smsCreditReminderTemplate).
 * One message per shop. The message id is built from the caller's requestId
 * and the shop, so sending the same request twice queues each shop once.
 * Owners and managers may text any shop; a distributor only its own.
 */
export async function runSendCreditReminders(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<SendRemindersResult> {
  if (caller.role !== 'owner' && caller.role !== 'manager' && caller.role !== 'distributor') {
    throw fail('permission-denied', 'forbidden', 'You cannot send reminders.');
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw fail('invalid-argument', 'invalid_request', 'Choose between 1 and 200 shops.');
  }
  const { requestId } = parsed.data;
  const customerIds = [...new Set(parsed.data.customerIds)];

  const refs = financeRefs(caller.companyId, db);
  const company = await refs.company.get();
  if (company.get('settings.smsEnabled') !== true) {
    throw fail('failed-precondition', 'sms_off', 'SMS is switched off in Settings.');
  }
  const template = textOf(company.get('settings.smsCreditReminderTemplate'));

  const snapshots = await db.getAll(...customerIds.map((id) => refs.party('customer', id)));
  const distributorNames = new Map<string, string>();
  const nameOf = async (distributorId: string): Promise<string> => {
    const known = distributorNames.get(distributorId);
    if (known !== undefined) return known;
    const doc = await refs.party('distributor', distributorId).get();
    const name = textOf(doc.get('name'));
    distributorNames.set(distributorId, name);
    return name;
  };

  const result: SendRemindersResult = { queued: 0, alreadyQueued: 0, skipped: [] };
  for (const [index, customer] of snapshots.entries()) {
    const customerId = customerIds[index] ?? '';
    const skip = (reason: SkipReason): void => {
      result.skipped.push({ customerId, reason });
    };
    if (!customer.exists) {
      skip('not_found');
      continue;
    }
    const distributorId = textOf(customer.get('distributorId'));
    if (caller.role === 'distributor' && distributorId !== caller.distributorId) {
      skip('not_yours');
      continue;
    }
    if (customer.get('active') === false) {
      skip('inactive');
      continue;
    }
    const balance = intOr(customer.get('balance'), 0);
    if (balance <= 0) {
      skip('no_balance');
      continue;
    }
    const to = firstMobile(customer.get('phones'), customer.get('phone'));
    if (to === null) {
      skip('no_number');
      continue;
    }

    const distributorName = await nameOf(distributorId);
    const message = renderCreditReminder(template, {
      customerName: textOf(customer.get('name')),
      distributorName,
      balance,
    });
    const queued = await enqueueSms(db, caller.companyId, {
      id: `credit_${requestId}_${customerId}`,
      to,
      text: message.text,
      template: message.template,
      kind: 'credit_reminder',
      distributorId,
      distributorName,
      orderId: null,
      orderNo: '',
    });
    if (queued.created) result.queued += 1;
    else result.alreadyQueued += 1;
  }
  return result;
}
