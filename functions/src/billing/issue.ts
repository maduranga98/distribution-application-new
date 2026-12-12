import {
  FieldValue,
  Timestamp,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { counterRef, formatDocumentNumber, nextCounterValue } from '../auth/counter';
import type { Caller } from '../auth/policy';
import { markerFields } from '../finance/apply';
import { markerId } from '../finance/model';
import { colomboToday } from '../orders/billing';
import type { BillInputLine, BillTotals } from './calc';
import {
  planBill,
  readPlanDistributor,
  readPlanSettings,
  type PlanFailure,
} from './plan';

/** The document types of the invoice history: one entry per thing that happened to the bill. */
export type BillHistoryType = 'issued' | 'notice_sent' | 'cancelled';

export type BillHistoryEntry = {
  type: BillHistoryType;
  by: string;
  at: Timestamp;
  note: string;
};

export type IssueContext = {
  tx: Transaction;
  db: Firestore;
  companyRef: DocumentReference;
  /** The company document, already read in this transaction. */
  company: DocumentSnapshot;
  caller: Caller;
};

export type IssueRequest = {
  distributorId: string;
  lines: readonly BillInputLine[];
  order: { id: string; no: string } | null;
  note: string;
  override: { reason: string } | null;
  /** The submit id of a manual bill, so a retried request is recognised. */
  clientRef?: string;
};

export type IssuedBill = {
  /** The document id, which is also the bill number. */
  billId: string;
  billNo: string;
  total: number;
  totals: BillTotals;
  overridden: boolean;
};

const FAILURE_STATUS = {
  inactive_distributor: 'failed-precondition',
  nothing_to_bill: 'failed-precondition',
  invalid_bill: 'failed-precondition',
  credit_limit_exceeded: 'failed-precondition',
  credit_override_forbidden: 'permission-denied',
} as const;

export function failureToError(failure: PlanFailure): HttpsError {
  return new HttpsError(FAILURE_STATUS[failure.code], failure.message, {
    code: failure.code,
    ...failure.details,
  });
}

/**
 * Issues a distributor bill inside the caller's transaction: the one function
 * both advanceOrder (set to billed) and the manual bill callable use, so a
 * bill is priced, numbered, credit-checked and recorded the same way.
 *
 * It writes, together: the bill at invoices/{billNo}, the next bill counter,
 * the distributor's outstanding balance, a ledger entry for the balance, the
 * finance marker that tells onInvoiceCreatedBalance the bill is already on the
 * balance (so it is never counted twice), and (when the credit limit was
 * overridden) an audit log entry. The balance is written here, not by a
 * trigger, because the credit check of the next bill must see it at once.
 * The bill starts with its whole total due. Every read comes
 * before the first write, as a transaction requires, so call it before the
 * caller writes anything of its own.
 */
export async function issueBill(ctx: IssueContext, request: IssueRequest): Promise<IssuedBill> {
  const { tx, db, companyRef, company, caller } = ctx;
  if (company.get('settings.mode') === 'direct') {
    throw new HttpsError('failed-precondition', 'Company bills are not used in direct mode.', {
      code: 'direct_mode',
    });
  }

  const distributorRef = companyRef.collection('distributors').doc(request.distributorId);
  const counter = counterRef(caller.companyId, 'bill', db);
  const [distributorSnap, counterSnap] = await Promise.all([tx.get(distributorRef), tx.get(counter)]);
  if (!distributorSnap.exists) {
    throw new HttpsError('failed-precondition', 'The distributor is missing or inactive.', {
      code: 'inactive_distributor',
    });
  }

  const settings = readPlanSettings(company.get('settings'));
  const rawPrefix: unknown = company.get('settings.billPrefix');
  const prefix = typeof rawPrefix === 'string' && rawPrefix !== '' ? rawPrefix : 'DB';
  const counterValue = nextCounterValue(counterSnap);
  const billNo = formatDocumentNumber(prefix, counterValue);

  const plan = planBill({
    billNo,
    distributorId: request.distributorId,
    distributor: readPlanDistributor(distributorSnap.data()),
    settings,
    lines: request.lines,
    order: request.order,
    note: request.note,
    today: colomboToday(),
    role: caller.role,
    override: request.override,
  });
  if (!plan.ok) throw failureToError(plan);

  const billRef = companyRef.collection('invoices').doc(billNo);
  const { invoice } = plan;
  const history: BillHistoryEntry[] = [
    { type: 'issued', by: caller.uid, at: Timestamp.now(), note: invoice.orderNo || invoice.note },
  ];

  tx.set(counter, { value: counterValue }, { merge: true });
  tx.create(billRef, {
    ...invoice,
    balanceDue: invoice.totals.total,
    paymentStatus: 'unpaid',
    ...(request.clientRef ? { clientRef: request.clientRef } : {}),
    history,
    createdBy: caller.uid,
    createdAt: FieldValue.serverTimestamp(),
  });
  tx.update(distributorRef, { balance: plan.balanceAfter });
  tx.create(
    companyRef.collection('financeProcessed').doc(markerId('invoice', billNo)),
    markerFields({
      kind: 'invoice',
      subtype: 'bill',
      sourceId: billNo,
      partyType: 'distributor',
      partyId: request.distributorId,
      distributorId: request.distributorId,
      status: 'applied',
      effect: invoice.totals.total,
    }),
  );
  tx.create(companyRef.collection('distributorLedger').doc(billNo), {
    distributorId: request.distributorId,
    kind: 'bill',
    refType: 'invoice',
    refId: billNo,
    refNo: billNo,
    amount: invoice.totals.total,
    balanceAfter: plan.balanceAfter,
    createdBy: caller.uid,
    createdAt: FieldValue.serverTimestamp(),
  });
  if (plan.overridden && invoice.creditOverride) {
    tx.create(companyRef.collection('auditLog').doc(), {
      at: FieldValue.serverTimestamp(),
      what: 'bill.creditOverride',
      who: { uid: caller.uid, role: caller.role },
      old: { balance: plan.credit.balance, creditLimit: plan.credit.creditLimit },
      new: {
        billNo,
        billTotal: plan.credit.billTotal,
        balance: plan.balanceAfter,
        overBy: plan.credit.overBy,
        reason: invoice.creditOverride.reason,
      },
      distributorId: request.distributorId,
      billNo,
    });
  }

  return {
    billId: billNo,
    billNo,
    total: invoice.totals.total,
    totals: invoice.totals,
    overridden: plan.overridden,
  };
}
