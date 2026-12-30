import { createHash } from 'node:crypto';
import { FieldValue, type DocumentSnapshot, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { adminDb } from '../admin';
import {
  FIXED_NUMBERING,
  counterRef,
  formatDocumentNumber,
  nextCounterValue,
} from '../auth/counter';
import type { Caller } from '../auth/policy';
import { parseInput } from '../auth/schemas';
import { loadBalances, simulate, stageMovements } from '../grn/ledger';
import { colomboToday } from '../orders/billing';
import { mayActFor } from '../stock/access';
import {
  isReturnStatus,
  readLines,
  type ClaimStatus,
  type ReturnLine,
  type ReturnStatus,
} from './model';
import {
  applyReceipt,
  claimLinesOf,
  claimTotal,
  planInspection,
  type InspectFailure,
} from './plan';
import { inspectSchema, receiveSchema, submitClaimSchema } from './schemas';

/**
 * The market return workflow. Each function checks who is calling, then does its
 * whole job in one Firestore transaction, and is safe to repeat: a second call on
 * a return already past the step changes nothing.
 *
 *   collected -> received    receiveMarketReturn   the goods reached the warehouse
 *   received  -> inspected   inspectMarketReturn   per line: resell, claim, destroy, back to supplier
 *   inspected -> claimed     submitClaim           the claim lines go to the company
 * The company's decision (claimed -> settled or rejected) is decideClaim in decide.ts.
 *
 * Every movement is checked against the returns area's balance inside the
 * transaction first: the stock trigger marks a refused movement permanently.
 */

export type ReturnActionResult = {
  returnId: string;
  status: ReturnStatus;
  alreadyDone: boolean;
  /** receive: lines that came in short. inspect: lines going into a claim. */
  lines: number;
  /** inspect: shop credit applied, in cents. */
  credit: number;
  /** inspect: the shop credit note number, or ''. */
  creditNoteNo: string;
};

export type ClaimResult = {
  claimId: string;
  claimNo: string;
  status: ClaimStatus;
  alreadyDone: boolean;
  totalValue: number;
  lineCount: number;
};

type StoredReturn = {
  status: ReturnStatus | null;
  distributorId: string;
  customerId: string;
  returnNo: string;
  lines: ReturnLine[] | null;
  claimId: string;
  /** The bill the goods were deducted on, or ''. */
  billNo: string;
};

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function readReturn(snap: DocumentSnapshot): StoredReturn {
  const status: unknown = snap.get('status');
  return {
    status: isReturnStatus(status) ? status : null,
    distributorId: text(snap.get('distributorId')),
    customerId: text(snap.get('customerId')),
    returnNo: text(snap.get('returnNo')) || snap.id,
    lines: readLines(snap.get('lines')),
    claimId: text(snap.get('claimId')),
    billNo: text(snap.get('billNo')),
  };
}

/** Only the distributor of the return works on it (the company decides claims, elsewhere). */
function authorize(caller: Caller, distributorId: string): void {
  if (caller.role !== 'distributor' || !mayActFor(caller, distributorId)) {
    throw new HttpsError('permission-denied', 'This return is not for your distributor.');
  }
}

function wrongStatus(status: ReturnStatus | null, action: string): HttpsError {
  return new HttpsError(
    'failed-precondition',
    `A return that is ${status ?? 'in an unknown state'} cannot be ${action}.`,
    { code: 'wrong_status', status },
  );
}

function invalidLines(): HttpsError {
  return new HttpsError('failed-precondition', 'The lines on this return are not valid.', {
    code: 'invalid_lines',
  });
}

const INSPECT_MESSAGES: Record<InspectFailure['code'], string> = {
  not_received: 'Receive the return before inspecting it.',
  missing_line: 'Choose an outcome for every line that was received.',
  duplicate_line: 'List each line once.',
  bad_credit: 'The credit for a line cannot be more than the received quantity at price.',
  photo_required: 'Add a photo to destroy goods worth more than the approval limit.',
};

function result(
  returnId: string,
  status: ReturnStatus,
  alreadyDone: boolean,
  lines = 0,
  credit = 0,
  creditNoteNo = '',
): ReturnActionResult {
  return { returnId, status, alreadyDone, lines, credit, creditNoteNo };
}

// ------------------------------------------------------------ receiveMarketReturn

export async function runReceiveMarketReturn(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<ReturnActionResult> {
  const { returnId, lines: entries } = parseInput(receiveSchema, data);
  const ref = db.doc(`companies/${caller.companyId}/marketReturns/${returnId}`);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'Return not found.');
    const stored = readReturn(snap);
    authorize(caller, stored.distributorId);

    if (stored.status === 'received') return result(returnId, 'received', true);
    if (stored.status !== 'collected') throw wrongStatus(stored.status, 'received');
    if (stored.lines === null) throw invalidLines();

    const received = new Map(entries.map((entry) => [entry.index, entry.receivedQty]));
    if ([...received.keys()].some((index) => index >= (stored.lines?.length ?? 0))) {
      throw new HttpsError('invalid-argument', 'That line is not on this return.', {
        code: 'invalid_received',
      });
    }
    const applied = applyReceipt(stored.lines, received);
    if (!applied) {
      throw new HttpsError(
        'invalid-argument',
        'A received quantity cannot be more than was collected.',
        { code: 'invalid_received' },
      );
    }
    tx.update(ref, {
      status: 'received',
      lines: applied.lines,
      shortLines: applied.shortLines,
      receivedBy: caller.uid,
      receivedAt: FieldValue.serverTimestamp(),
    });
    return result(returnId, 'received', false, applied.shortLines);
  });
}

// ----------------------------------------------------------- inspectMarketReturn

export async function runInspectMarketReturn(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<ReturnActionResult> {
  const { returnId, lines: inputs } = parseInput(inspectSchema, data);
  const companyId = caller.companyId;
  const companyRef = db.doc(`companies/${companyId}`);
  const ref = companyRef.collection('marketReturns').doc(returnId);

  return db.runTransaction(async (tx) => {
    const [snap, companySnap] = await Promise.all([tx.get(ref), tx.get(companyRef)]);
    if (!snap.exists) throw new HttpsError('not-found', 'Return not found.');
    const stored = readReturn(snap);
    authorize(caller, stored.distributorId);

    if (
      stored.status === 'inspected' ||
      stored.status === 'claimed' ||
      stored.status === 'settled'
    ) {
      return result(returnId, stored.status, true);
    }
    if (stored.status !== 'received') throw wrongStatus(stored.status, 'inspected');
    if (stored.lines === null) throw invalidLines();

    const threshold: unknown = companySnap.get('settings.stockAdjustApprovalValue');
    const plan = planInspection({
      returnId,
      returnNo: stored.returnNo,
      distributorId: stored.distributorId,
      lines: stored.lines,
      inputs,
      actor: caller.uid,
      approvalValue: typeof threshold === 'number' ? threshold : 0,
    });
    if (!plan.ok) {
      throw new HttpsError('failed-precondition', INSPECT_MESSAGES[plan.failure.code], {
        code: plan.failure.code,
        index: plan.failure.index,
      });
    }

    // Reads first: the returns-area balances, then the shop credit counter.
    const allowNegative = companySnap.get('settings.allowNegativeStock') === true;
    const balances = await loadBalances(tx, companyRef, plan.movements);
    const { failure, next } = simulate(plan.movements, balances, allowNegative);
    if (failure) {
      throw new HttpsError(
        'failed-precondition',
        'There is not enough stock in the returns area for this. Check the stock and try again.',
        { code: 'returns_stock_short', productId: failure.productId, available: failure.available },
      );
    }
    // Goods taken off a bill were credited there, so the shop is not credited again.
    const wantsCredit = plan.credit > 0 && stored.billNo === '';
    if (wantsCredit && stored.customerId === '') {
      throw new HttpsError('failed-precondition', 'This return has no shop to credit.', {
        code: 'no_customer',
      });
    }
    const counter = counterRef(companyId, 'shopCreditNote', db);
    const counterSnap = wantsCredit ? await tx.get(counter) : null;

    stageMovements(tx, db, companyId, plan.movements, next);

    let creditNoteNo = '';
    if (wantsCredit && counterSnap) {
      const value = nextCounterValue(counterSnap);
      creditNoteNo = formatDocumentNumber(FIXED_NUMBERING.shopCreditNote, value);
      tx.set(counter, { value }, { merge: true });
      // Created by id, so a retry of this transaction can never credit the shop twice.
      tx.create(companyRef.collection('balanceAdjustments').doc(`mr_${returnId}`), {
        type: 'credit_note',
        partyType: 'customer',
        partyId: stored.customerId,
        customerId: stored.customerId,
        distributorId: stored.distributorId,
        amount: -plan.credit,
        date: colomboToday(),
        reason: `Market return ${stored.returnNo} (${creditNoteNo})`,
        refType: 'marketReturn',
        refId: returnId,
        createdBy: caller.uid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    tx.update(ref, {
      status: 'inspected',
      lines: plan.lines,
      creditTotal: wantsCredit ? plan.credit : 0,
      creditNoteNo,
      ...(wantsCredit ? { creditAppliedAt: FieldValue.serverTimestamp() } : {}),
      inspectedBy: caller.uid,
      inspectedAt: FieldValue.serverTimestamp(),
    });
    const credited = wantsCredit ? plan.credit : 0;
    return result(returnId, 'inspected', false, plan.claimLines, credited, creditNoteNo);
  });
}

// ------------------------------------------------------------------- submitClaim

/** The same set of returns always gives the same claim id, so a repeat finds the first claim. */
export function claimIdFor(returnIds: readonly string[]): string {
  const key = [...new Set(returnIds)].sort().join('|');
  return `clm_${createHash('sha1').update(key).digest('hex').slice(0, 20)}`;
}

export async function runSubmitClaim(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<ClaimResult> {
  const { returnIds: rawIds, note } = parseInput(submitClaimSchema, data);
  const returnIds = [...new Set(rawIds)].sort();
  if (caller.role !== 'distributor' || caller.distributorId === null) {
    throw new HttpsError('permission-denied', 'Only a distributor can submit a claim.');
  }
  const distributorId = caller.distributorId;
  const companyId = caller.companyId;
  const companyRef = db.doc(`companies/${companyId}`);
  const claimRef = companyRef.collection('marketClaims').doc(claimIdFor(returnIds));

  return db.runTransaction(async (tx) => {
    const [claimSnap, returnSnaps] = await Promise.all([
      tx.get(claimRef),
      tx.getAll(...returnIds.map((id) => companyRef.collection('marketReturns').doc(id))),
    ]);
    if (claimSnap.exists) {
      if (text(claimSnap.get('distributorId')) !== distributorId) {
        throw new HttpsError('permission-denied', 'This claim is not for your distributor.');
      }
      return {
        claimId: claimRef.id,
        claimNo: text(claimSnap.get('claimNo')),
        status: claimSnap.get('status') as ClaimStatus,
        alreadyDone: true,
        totalValue: Number(claimSnap.get('totalValue') ?? 0),
        lineCount: Array.isArray(claimSnap.get('lines'))
          ? (claimSnap.get('lines') as unknown[]).length
          : 0,
      };
    }

    const returns = returnSnaps.map((snap) => {
      if (!snap.exists) throw new HttpsError('not-found', 'A return in this claim was not found.');
      const stored = readReturn(snap);
      authorize(caller, stored.distributorId);
      if (stored.status !== 'inspected' || stored.lines === null) {
        throw new HttpsError(
          'failed-precondition',
          'Only inspected returns that are not yet claimed can go into a claim.',
          { code: 'not_claimable', returnId: snap.id, status: stored.status },
        );
      }
      return { id: snap.id, lines: stored.lines };
    });
    for (const item of returns) {
      if (claimLinesOf([item]).length === 0) {
        throw new HttpsError(
          'failed-precondition',
          'A return in this claim has no lines marked for a claim.',
          { code: 'no_claim_lines', returnId: item.id },
        );
      }
    }
    const lines = claimLinesOf(returns);
    const totalValue = claimTotal(lines);

    const counter = counterRef(companyId, 'claim', db);
    const counterSnap = await tx.get(counter);
    const value = nextCounterValue(counterSnap);
    const claimNo = formatDocumentNumber(FIXED_NUMBERING.claim, value);
    tx.set(counter, { value }, { merge: true });

    tx.create(claimRef, {
      claimNo,
      distributorId,
      returnIds,
      lines,
      totalValue,
      status: 'submitted',
      note,
      submittedBy: caller.uid,
      submittedAt: FieldValue.serverTimestamp(),
    });
    for (const id of returnIds) {
      tx.update(companyRef.collection('marketReturns').doc(id), {
        status: 'claimed',
        claimId: claimRef.id,
        claimNo,
      });
    }
    return {
      claimId: claimRef.id,
      claimNo,
      status: 'submitted',
      alreadyDone: false,
      totalValue,
      lineCount: lines.length,
    };
  });
}
