import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { textOf } from '../billing/plan';
import { SAFE_ID, financeRefs, isPaymentStatus, type PaymentStatus } from './model';
import { canTransition, takesBack } from './plan';

const statusSchema = z.object({
  paymentId: z.string().regex(SAFE_ID),
  status: z.enum(['banked', 'bounced', 'cancelled']),
  reason: z.string().trim().max(200).optional(),
});

export type SetPaymentStatusResult = {
  paymentId: string;
  status: PaymentStatus;
  alreadyDone: boolean;
};

function fail(
  code: 'permission-denied' | 'failed-precondition' | 'invalid-argument' | 'not-found',
  detail: string,
  message: string,
): HttpsError {
  return new HttpsError(code, message, { code: detail });
}

/**
 * setPaymentStatus: marks a payment banked, bounced or cancelled. Owners and
 * managers may change any payment of the company; a distributor only the
 * payments its own shops made. A bounced or cancelled payment needs a reason.
 * The change is written here and audited; onPaymentStatusChanged then takes
 * the money back off the balance, exactly once. Repeating the same change is
 * a harmless no-op.
 */
export async function runSetPaymentStatus(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<SetPaymentStatusResult> {
  if (caller.role !== 'owner' && caller.role !== 'manager' && caller.role !== 'distributor') {
    throw fail('permission-denied', 'forbidden', 'You cannot change a payment.');
  }
  const parsed = statusSchema.safeParse(data);
  if (!parsed.success) {
    throw fail('invalid-argument', 'invalid_request', 'Choose a payment and a new status.');
  }
  const { paymentId, status: target } = parsed.data;
  const reason = parsed.data.reason ?? '';
  if (takesBack(target) && reason === '') {
    throw fail('invalid-argument', 'reason_required', 'Give a reason.');
  }

  const refs = financeRefs(caller.companyId, db);
  const paymentRef = refs.payment(paymentId);

  return db.runTransaction(async (tx): Promise<SetPaymentStatusResult> => {
    const payment = await tx.get(paymentRef);
    if (!payment.exists) throw fail('not-found', 'not_found', 'Payment not found.');

    if (caller.role === 'distributor') {
      const own =
        payment.get('type') === 'customer' &&
        caller.distributorId !== null &&
        textOf(payment.get('distributorId')) === caller.distributorId;
      if (!own) throw fail('permission-denied', 'forbidden', 'You cannot change this payment.');
    }

    const raw: unknown = payment.get('status');
    const current: PaymentStatus = isPaymentStatus(raw) ? raw : 'received';
    if (current === target) return { paymentId, status: current, alreadyDone: true };
    if (!canTransition(current, target)) {
      throw fail(
        'failed-precondition',
        'invalid_transition',
        `A ${current} payment cannot become ${target}.`,
      );
    }

    const patch: Record<string, unknown> = {
      status: target,
      statusChangedAt: FieldValue.serverTimestamp(),
      statusChangedBy: caller.uid,
      statusReason: reason,
    };
    if (target === 'banked') patch.bankedAt = FieldValue.serverTimestamp();
    tx.update(paymentRef, patch);
    tx.create(refs.audit(), {
      at: FieldValue.serverTimestamp(),
      what: `payment.${target}`,
      who: { uid: caller.uid, role: caller.role },
      old: { status: current },
      new: { status: target, reason },
      paymentId,
      partyType: textOf(payment.get('type')),
      partyId: textOf(payment.get('partyId')),
      distributorId: textOf(payment.get('distributorId')),
    });
    return { paymentId, status: target, alreadyDone: false };
  });
}
