import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { textOf } from '../billing/plan';
import { SAFE_ID, financeRefs } from './model';

const holdSchema = z.object({
  customerId: z.string().regex(SAFE_ID),
  hold: z.boolean(),
  reason: z.string().trim().max(200).optional(),
});

export type SetCreditHoldResult = { customerId: string; hold: boolean; alreadyDone: boolean };

function fail(
  code: 'permission-denied' | 'invalid-argument' | 'not-found',
  detail: string,
  message: string,
): HttpsError {
  return new HttpsError(code, message, { code: detail });
}

/**
 * setCreditHold: puts a shop on credit hold, or takes it off. Owners and
 * managers may hold any shop; a distributor only its own. Placing a hold needs
 * a reason. The fields are written here only (the customers rule refuses a
 * client write of them) and every change is audited. Repeating the current
 * state is a no-op.
 */
export async function runSetCreditHold(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<SetCreditHoldResult> {
  if (caller.role !== 'owner' && caller.role !== 'manager' && caller.role !== 'distributor') {
    throw fail('permission-denied', 'forbidden', 'You cannot change a credit hold.');
  }
  const parsed = holdSchema.safeParse(data);
  if (!parsed.success) {
    throw fail('invalid-argument', 'invalid_request', 'Choose a shop and say hold or release.');
  }
  const { customerId, hold } = parsed.data;
  const reason = parsed.data.reason ?? '';
  if (hold && reason === '') throw fail('invalid-argument', 'reason_required', 'Give a reason.');

  const refs = financeRefs(caller.companyId, db);
  const ref = refs.party('customer', customerId);

  return db.runTransaction(async (tx): Promise<SetCreditHoldResult> => {
    const customer = await tx.get(ref);
    if (!customer.exists) throw fail('not-found', 'not_found', 'Shop not found.');
    const distributorId = textOf(customer.get('distributorId'));
    if (
      caller.role === 'distributor' &&
      (caller.distributorId === null || distributorId !== caller.distributorId)
    ) {
      throw fail('permission-denied', 'forbidden', 'You cannot change this shop.');
    }

    const current = customer.get('creditHold') === true;
    if (current === hold) return { customerId, hold, alreadyDone: true };

    tx.update(ref, {
      creditHold: hold,
      creditHoldReason: hold ? reason : '',
      creditHoldBy: caller.uid,
      creditHoldAt: FieldValue.serverTimestamp(),
    });
    tx.create(refs.audit(), {
      at: FieldValue.serverTimestamp(),
      what: hold ? 'customer.creditHold' : 'customer.creditRelease',
      who: { uid: caller.uid, role: caller.role },
      old: { creditHold: current },
      new: { creditHold: hold, reason },
      customerId,
      distributorId,
    });
    return { customerId, hold, alreadyDone: false };
  });
}
