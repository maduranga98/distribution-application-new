import {
  FieldValue,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { textOf } from '../billing/plan';
import { colomboToday } from '../orders/billing';
import {
  MAX_AMOUNT,
  SAFE_ID,
  financeRefs,
  isPartyType,
  isPaymentStatus,
  type FinanceRefs,
  type PaymentStatus,
} from './model';
import { canTransition, takesBack } from './plan';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const statusSchema = z.object({
  paymentId: z.string().regex(SAFE_ID),
  status: z.enum(['banked', 'bounced', 'cancelled']),
  reason: z.string().trim().max(200).optional(),
  /** Bounced only: the bank's fee in cents, charged to the payer as a correction. */
  bounceCharge: z.number().int().min(0).max(MAX_AMOUNT).optional(),
  /** Bounced only: the date the bank returned the cheque (YYYY-MM-DD, not in the future). */
  bouncedAt: z.string().regex(DATE_ONLY).optional(),
});

export type SetPaymentStatusResult = {
  paymentId: string;
  status: PaymentStatus;
  alreadyDone: boolean;
};

export function fail(
  code: 'permission-denied' | 'failed-precondition' | 'invalid-argument' | 'not-found',
  detail: string,
  message: string,
): HttpsError {
  return new HttpsError(code, message, { code: detail });
}

export type StatusChange = {
  status: PaymentStatus;
  alreadyDone: boolean;
  /** The status the payment was in before this change. */
  from: PaymentStatus;
};

/**
 * The one place a payment's status is changed. It runs inside the caller's
 * transaction, on a payment snapshot the caller has already read (and checked
 * the caller may change): it refuses a transition that is not allowed, writes
 * the new status with who and why, and the audit entry. Repeating the current
 * status changes nothing. onPaymentStatusChanged then takes a bounced or
 * cancelled payment's money back off the balance, exactly once.
 *
 * runSetPaymentStatus uses it for one payment; createChequeDeposit uses it to
 * bank every cheque on a slip, so the audit log and the balance behaviour are
 * the same either way. `extra` adds fields to the payment's update.
 */
export function changePaymentStatus(
  tx: Transaction,
  refs: FinanceRefs,
  caller: Caller,
  payment: DocumentSnapshot,
  target: PaymentStatus,
  reason: string,
  extra: Record<string, unknown> = {},
): StatusChange {
  const raw: unknown = payment.get('status');
  const current: PaymentStatus = isPaymentStatus(raw) ? raw : 'received';
  if (current === target) return { status: current, alreadyDone: true, from: current };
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
    ...extra,
  };
  if (target === 'banked') patch.bankedAt = FieldValue.serverTimestamp();
  tx.update(payment.ref, patch);
  tx.create(refs.audit(), {
    at: FieldValue.serverTimestamp(),
    what: `payment.${target}`,
    who: { uid: caller.uid, role: caller.role },
    old: { status: current },
    new: { status: target, reason },
    paymentId: payment.id,
    partyType: textOf(payment.get('type')),
    partyId: textOf(payment.get('partyId')),
    distributorId: textOf(payment.get('distributorId')),
  });
  return { status: target, alreadyDone: false, from: current };
}

/**
 * The bank's fee for a bounced cheque, as a correction on the payer's balance
 * (positive, so the payer owes it). Its id is built from the payment, so a
 * payment is charged at most once. The balance function applies it.
 */
function createBounceCharge(
  tx: Transaction,
  refs: FinanceRefs,
  caller: Caller,
  payment: DocumentSnapshot,
  charge: number,
  date: string,
): void {
  const type = payment.get('type');
  const partyType = isPartyType(type) ? type : 'customer';
  const partyId = textOf(payment.get('partyId'));
  tx.create(refs.adjustment(`bounce_${payment.id}`), {
    type: 'correction',
    partyType,
    partyId,
    ...(partyType === 'customer' ? { customerId: partyId } : {}),
    distributorId: textOf(payment.get('distributorId')),
    amount: charge,
    reason: 'Bounce charge',
    date,
    paymentId: payment.id,
    createdBy: caller.uid,
    createdAt: FieldValue.serverTimestamp(),
  });
}

/**
 * setPaymentStatus: marks a payment banked, bounced or cancelled. Owners and
 * managers may change any payment of the company; a distributor only the
 * payments its own shops made. A bounced or cancelled payment needs a reason.
 * A bounce may carry the bank's fee (bounceCharge, cents) and the date it was
 * returned (bouncedAt); the fee is charged to the payer in the same
 * transaction. The change is written here and audited; onPaymentStatusChanged
 * then takes the money back off the balance, exactly once. Repeating the same
 * change is a harmless no-op.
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
  const charge = parsed.data.bounceCharge ?? 0;
  const today = colomboToday();
  const bouncedAt = parsed.data.bouncedAt ?? today;
  if (
    target !== 'bounced' &&
    (parsed.data.bounceCharge !== undefined || parsed.data.bouncedAt !== undefined)
  ) {
    throw fail(
      'invalid-argument',
      'bounce_only',
      'A charge and a date apply to a bounced cheque only.',
    );
  }
  if (bouncedAt > today) {
    throw fail('invalid-argument', 'invalid_date', 'The bounce date cannot be in the future.');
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

    const extra: Record<string, unknown> = {};
    if (target === 'bounced') {
      extra.bouncedAt = bouncedAt;
      if (charge > 0) extra.bounceCharge = charge;
    }
    const change = changePaymentStatus(tx, refs, caller, payment, target, reason, extra);
    if (!change.alreadyDone && target === 'bounced' && charge > 0) {
      createBounceCharge(tx, refs, caller, payment, charge, bouncedAt);
    }
    return { paymentId, status: change.status, alreadyDone: change.alreadyDone };
  });
}
