import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { adminDb } from '../admin';
import {
  FIXED_NUMBERING,
  counterRef,
  formatDocumentNumber,
  nextCounterValue,
} from '../auth/counter';
import type { Caller } from '../auth/policy';
import { intOr, textOf } from '../billing/plan';
import { colomboToday } from '../orders/billing';
import { MAX_DEPOSIT_CHEQUES, planDeposit, type DepositCandidate } from './depositPlan';
import { SAFE_ID, financeRefs } from './model';
import { changePaymentStatus, fail } from './status';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const depositSchema = z.object({
  paymentIds: z.array(z.string().regex(SAFE_ID)).min(1).max(MAX_DEPOSIT_CHEQUES),
  bankName: z.string().trim().min(1).max(80),
  /** The last four digits only: a full account number is never stored on a slip. */
  accountLast4: z
    .string()
    .regex(/^\d{4}$/)
    .optional(),
  date: z.string().regex(DATE_ONLY),
  requestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
});

export type CreateChequeDepositResult = {
  depositId: string;
  depositNo: string;
  chequeCount: number;
  totalAmount: number;
  /** True when this request had already been made: nothing was changed. */
  alreadyDone: boolean;
};

function candidateOf(data: Record<string, unknown> | undefined): DepositCandidate {
  const source = data ?? {};
  return {
    type: textOf(source.type),
    method: textOf(source.method),
    status: source.status === undefined ? 'received' : textOf(source.status),
    chequeDate: DATE_ONLY.test(textOf(source.chequeDate)) ? textOf(source.chequeDate) : '',
    distributorId: textOf(source.distributorId),
    chequeDepositId: textOf(source.chequeDepositId),
    amount: intOr(source.amount, 0),
    chequeNo: textOf(source.chequeNo),
  };
}

/**
 * createChequeDeposit: puts cheques that are ready to bank (method cheque,
 * status received, cheque date today or earlier) on a numbered deposit slip
 * (DEP-000123) and marks each one banked, in one transaction, through the same
 * status change as setPaymentStatus. Any cheque that cannot go on the slip
 * (already banked, bounced, cancelled, post-dated, on another slip, another
 * distributor's) rejects the whole request and names the offenders. The same
 * requestId returns the first slip and changes nothing.
 *
 * Owners and managers may deposit the cheques of one distributor per slip; a
 * distributor only its own shops' cheques.
 */
export async function runCreateChequeDeposit(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<CreateChequeDepositResult> {
  if (caller.role !== 'owner' && caller.role !== 'manager' && caller.role !== 'distributor') {
    throw fail('permission-denied', 'forbidden', 'You cannot bank cheques.');
  }
  if (caller.role === 'distributor' && caller.distributorId === null) {
    throw fail('permission-denied', 'forbidden', 'Your account has no distributor.');
  }
  const parsed = depositSchema.safeParse(data);
  if (!parsed.success) {
    throw fail(
      'invalid-argument',
      'invalid_request',
      'Choose up to 100 cheques, a bank, a date and a request id.',
    );
  }
  const input = parsed.data;
  const today = colomboToday();
  if (input.date > today) {
    throw fail('invalid-argument', 'invalid_date', 'The deposit date cannot be in the future.');
  }

  const refs = financeRefs(caller.companyId, db);
  const deposits = refs.company.collection('chequeDeposits');
  const paymentIds = [...new Set(input.paymentIds)];

  return db.runTransaction(async (tx): Promise<CreateChequeDepositResult> => {
    // All reads first: an earlier request, the payments and the counter.
    const earlier = await tx.get(deposits.where('requestId', '==', input.requestId).limit(1));
    const paymentSnaps = await tx.getAll(...paymentIds.map((id) => refs.payment(id)));
    const counterSnap = await tx.get(counterRef(caller.companyId, 'deposit', db));

    const previous = earlier.docs[0];
    if (previous) {
      if (
        caller.role === 'distributor' &&
        textOf(previous.get('distributorId')) !== caller.distributorId
      ) {
        throw fail('permission-denied', 'forbidden', 'You cannot use this request.');
      }
      return {
        depositId: previous.id,
        depositNo: textOf(previous.get('depositNo')),
        chequeCount: intOr(previous.get('chequeCount'), 0),
        totalAmount: intOr(previous.get('totalAmount'), 0),
        alreadyDone: true,
      };
    }

    const candidates = new Map<string, DepositCandidate | null>();
    for (const snap of paymentSnaps) {
      candidates.set(snap.id, snap.exists ? candidateOf(snap.data()) : null);
    }
    const plan = planDeposit({
      paymentIds,
      payments: candidates,
      callerDistributorId: caller.role === 'distributor' ? caller.distributorId : null,
      today,
    });
    if (!plan.ok) {
      throw new HttpsError('failed-precondition', 'Some cheques cannot be banked.', {
        code: 'deposit_rejected',
        offenders: plan.offenders,
      });
    }

    const counterValue = nextCounterValue(counterSnap);
    const depositNo = formatDocumentNumber(FIXED_NUMBERING.deposit, counterValue);
    const depositRef = deposits.doc();

    tx.set(counterRef(caller.companyId, 'deposit', db), { value: counterValue }, { merge: true });
    tx.create(depositRef, {
      depositNo,
      requestId: input.requestId,
      distributorId: plan.distributorId,
      bankName: input.bankName,
      ...(input.accountLast4 !== undefined ? { accountLast4: input.accountLast4 } : {}),
      date: input.date,
      paymentIds: plan.paymentIds,
      totalAmount: plan.totalAmount,
      chequeCount: plan.chequeCount,
      createdBy: caller.uid,
      createdAt: FieldValue.serverTimestamp(),
    });

    const byId = new Map(paymentSnaps.map((snap) => [snap.id, snap]));
    for (const id of plan.paymentIds) {
      const snap = byId.get(id);
      if (!snap) continue;
      changePaymentStatus(tx, refs, caller, snap, 'banked', '', { chequeDepositId: depositRef.id });
    }
    tx.create(refs.audit(), {
      at: FieldValue.serverTimestamp(),
      what: 'cheque.deposit',
      who: { uid: caller.uid, role: caller.role },
      old: {},
      new: {
        depositNo,
        bankName: input.bankName,
        chequeCount: plan.chequeCount,
        totalAmount: plan.totalAmount,
      },
      depositId: depositRef.id,
      distributorId: plan.distributorId,
    });

    return {
      depositId: depositRef.id,
      depositNo,
      chequeCount: plan.chequeCount,
      totalAmount: plan.totalAmount,
      alreadyDone: false,
    };
  });
}
