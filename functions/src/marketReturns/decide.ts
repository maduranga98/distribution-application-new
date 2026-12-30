import { FieldValue, type Firestore } from 'firebase-admin/firestore';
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
import { readPlanDistributor, readPlanSettings } from '../billing/plan';
import { loadBalances, simulate, stageMovements } from '../grn/ledger';
import { colomboToday } from '../orders/billing';
import { requireStaff } from '../stock/access';
import type { ClaimStatus } from './model';
import {
  planDecision,
  readClaimLines,
  type DecisionFailure,
  type DecisionLineInput,
} from './decidePlan';
import { decideClaimSchema } from './schemas';

/**
 * The company's answer to a claim, in one transaction:
 *   - the approved units leave the distributor's returns area (the company takes them back);
 *     rejected units stay there for the distributor to deal with
 *   - the credit becomes a credit note on the distributor's balance
 *   - the claim and its returns are closed
 * A claim is decided once; a repeat changes nothing.
 */

export type DecideClaimResult = {
  claimId: string;
  claimNo: string;
  status: ClaimStatus;
  alreadyDone: boolean;
  approvedValue: number;
  creditNoteNo: string;
};

const DECISION_MESSAGES: Record<DecisionFailure['code'], string> = {
  missing_line: 'Decide every line of the claim.',
  duplicate_line: 'List each line once.',
  bad_quantity: 'The approved quantity cannot be more than was claimed.',
  bad_claim_credit: 'The credit for a line is more than the goods are worth.',
  note_required: 'Write a note when the claim is not approved in full.',
};

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export async function runDecideClaim(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<DecideClaimResult> {
  const input = parseInput(decideClaimSchema, data);
  const inputs: readonly DecisionLineInput[] = input.lines;
  requireStaff(caller);
  const companyId = caller.companyId;
  const companyRef = db.doc(`companies/${companyId}`);
  const claimRef = companyRef.collection('marketClaims').doc(input.claimId);

  return db.runTransaction(async (tx): Promise<DecideClaimResult> => {
    const [claimSnap, companySnap] = await Promise.all([tx.get(claimRef), tx.get(companyRef)]);
    if (!claimSnap.exists) throw new HttpsError('not-found', 'Claim not found.');
    const claimNo = text(claimSnap.get('claimNo'));
    const current = claimSnap.get('status') as ClaimStatus;
    if (current !== 'submitted') {
      return {
        claimId: claimRef.id,
        claimNo,
        status: current,
        alreadyDone: true,
        approvedValue: Number(claimSnap.get('approvedValue') ?? 0),
        creditNoteNo: text(claimSnap.get('creditNoteNo')),
      };
    }

    const distributorId = text(claimSnap.get('distributorId'));
    const lines = readClaimLines(claimSnap.get('lines'));
    const returnIds = claimSnap.get('returnIds') as unknown;
    if (lines === null || distributorId === '' || !Array.isArray(returnIds)) {
      throw new HttpsError('failed-precondition', 'This claim is not valid.', {
        code: 'invalid_claim',
      });
    }

    const productIds = [...new Set(lines.map((line) => line.productId))];
    const [distributorSnap, ...productSnaps] = await tx.getAll(
      companyRef.collection('distributors').doc(distributorId),
      ...productIds.map((id) => companyRef.collection('products').doc(id)),
    );
    if (!distributorSnap?.exists) throw new HttpsError('not-found', 'Distributor not found.');
    const settings = readPlanSettings(companySnap.get('settings'));
    const discount = readPlanDistributor(distributorSnap.data()).tradeDiscountPercent;
    const products = new Map(productSnaps.map((snap) => [snap.id, snap]));

    const plan = planDecision({
      claimId: claimRef.id,
      claimNo,
      distributorId,
      lines,
      inputs,
      note: input.note,
      actor: caller.uid,
      pricing: (productId) => {
        const price: unknown = products.get(productId)?.get('companyPrice');
        return {
          companyPrice:
            typeof price === 'number' && Number.isSafeInteger(price) && price > 0 ? price : 0,
          vatApplicable: products.get(productId)?.get('vatApplicable') !== false,
          tradeDiscountPercent: discount,
          vatRate: settings.vatRate,
        };
      },
    });
    if (!plan.ok) {
      throw new HttpsError('failed-precondition', DECISION_MESSAGES[plan.failure.code], {
        code: plan.failure.code,
        index: plan.failure.index,
      });
    }

    const allowNegative = companySnap.get('settings.allowNegativeStock') === true;
    const balances = await loadBalances(tx, companyRef, plan.movements);
    const { failure, next } = simulate(plan.movements, balances, allowNegative);
    if (failure) {
      throw new HttpsError(
        'failed-precondition',
        'The returns area holds less stock than you are approving.',
        { code: 'returns_stock_short', productId: failure.productId, available: failure.available },
      );
    }
    const counter = counterRef(companyId, 'creditNote', db);
    const counterSnap = plan.approvedValue > 0 ? await tx.get(counter) : null;

    stageMovements(tx, db, companyId, plan.movements, next);

    let creditNoteNo = '';
    if (counterSnap) {
      const value = nextCounterValue(counterSnap);
      creditNoteNo = formatDocumentNumber(FIXED_NUMBERING.creditNote, value);
      tx.set(counter, { value }, { merge: true });
      // Created by id, so a claim can never be credited twice. The balance trigger applies it.
      tx.create(companyRef.collection('balanceAdjustments').doc(`cn_${claimRef.id}`), {
        type: 'credit_note',
        partyType: 'distributor',
        partyId: distributorId,
        distributorId,
        amount: -plan.approvedValue,
        date: colomboToday(),
        reason: `Return claim ${claimNo} (${creditNoteNo})`,
        refType: 'marketClaim',
        refId: claimRef.id,
        createdBy: caller.uid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    tx.update(claimRef, {
      status: plan.status,
      lines: plan.lines,
      approvedValue: plan.approvedValue,
      creditNoteNo,
      decisionNote: input.note,
      decidedBy: caller.uid,
      decidedAt: FieldValue.serverTimestamp(),
    });
    for (const id of returnIds.filter((item): item is string => typeof item === 'string')) {
      tx.update(companyRef.collection('marketReturns').doc(id), {
        status: plan.settledReturns.has(id) ? 'settled' : 'rejected',
      });
    }
    return {
      claimId: claimRef.id,
      claimNo,
      status: plan.status,
      alreadyDone: false,
      approvedValue: plan.approvedValue,
      creditNoteNo,
    };
  });
}
