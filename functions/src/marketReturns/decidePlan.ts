import { returnsLocation } from '../stock/locations';
import {
  decisionOf,
  defaultClaimCredit,
  maxClaimCredit,
  type ClaimPricing,
  type Decision,
} from './claimValue';
import { isReason } from './model';
import type { ClaimLine, ReturnMovement } from './plan';

/** Pure planning of the company's decision on a claim. Nothing here reads or writes Firestore. */

export type DecisionLineInput = { index: number; approvedQty: number; credit: number };

export type DecidedClaimLine = ClaimLine & { approvedQty: number; approvedValue: number };

export type DecisionFailure = {
  code: 'missing_line' | 'duplicate_line' | 'bad_quantity' | 'bad_claim_credit' | 'note_required';
  index: number;
};

export type DecisionPlan =
  | {
      ok: true;
      status: Decision;
      lines: DecidedClaimLine[];
      movements: ReturnMovement[];
      approvedValue: number;
      /** Returns with at least one approved unit. */
      settledReturns: ReadonlySet<string>;
    }
  | { ok: false; failure: DecisionFailure };

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** Reads the stored claim lines; null when any is malformed. */
export function readClaimLines(raw: unknown): ClaimLine[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const lines: ClaimLine[] = [];
  for (const item of raw as unknown[]) {
    if (typeof item !== 'object' || item === null) return null;
    const line = item as Record<string, unknown>;
    const { returnId, productId, qty, reason, batchNo, unitCost, claimValue } = line;
    if (
      typeof returnId !== 'string' ||
      returnId === '' ||
      typeof productId !== 'string' ||
      productId === '' ||
      !isCount(qty) ||
      qty < 1 ||
      !isReason(reason) ||
      !isCount(unitCost) ||
      !isCount(claimValue)
    ) {
      return null;
    }
    lines.push({
      returnId,
      productId,
      qty,
      reason,
      batchNo: typeof batchNo === 'string' ? batchNo : '',
      unitCost,
      claimValue,
    });
  }
  return lines;
}

export function planDecision(params: {
  claimId: string;
  claimNo: string;
  distributorId: string;
  lines: readonly ClaimLine[];
  inputs: readonly DecisionLineInput[];
  note: string;
  actor: string;
  pricing: (productId: string) => ClaimPricing;
}): DecisionPlan {
  const { claimId, claimNo, distributorId, lines, inputs, note, actor, pricing } = params;
  const byIndex = new Map<number, DecisionLineInput>();
  for (const input of inputs) {
    if (byIndex.has(input.index)) return fail('duplicate_line', input.index);
    if (input.index >= lines.length) return fail('missing_line', input.index);
    byIndex.set(input.index, input);
  }

  const decided: DecidedClaimLine[] = [];
  const checks: { qty: number; approvedQty: number; credit: number; fullCredit: number }[] = [];
  const movements: ReturnMovement[] = [];
  const settledReturns = new Set<string>();
  let approvedValue = 0;

  for (const [index, line] of lines.entries()) {
    const input = byIndex.get(index);
    if (!input) return fail('missing_line', index);
    const { approvedQty, credit } = input;
    if (!isCount(approvedQty) || approvedQty > line.qty) return fail('bad_quantity', index);
    const price = pricing(line.productId);
    if (!isCount(credit) || credit > maxClaimCredit(approvedQty, line.unitCost, price)) {
      return fail('bad_claim_credit', index);
    }
    decided.push({ ...line, approvedQty, approvedValue: credit });
    checks.push({
      qty: line.qty,
      approvedQty,
      credit,
      fullCredit: defaultClaimCredit(line.qty, line.unitCost, price),
    });
    approvedValue += credit;
    if (approvedQty === 0) continue;
    settledReturns.add(line.returnId);
    movements.push({
      id: `clm_${claimId}_${index}`,
      data: {
        type: 'adjustment',
        productId: line.productId,
        qty: approvedQty,
        fromLocation: returnsLocation(distributorId),
        toLocation: null,
        refType: 'marketClaim',
        refId: claimId,
        refNo: claimNo,
        note: 'returned to company on an approved claim',
        createdBy: actor,
        distributorId,
      },
    });
  }

  const status = decisionOf(checks);
  if (status !== 'approved' && note.trim() === '') return fail('note_required', 0);
  return { ok: true, status, lines: decided, movements, approvedValue, settledReturns };
}

function fail(code: DecisionFailure['code'], index: number): DecisionPlan {
  return { ok: false, failure: { code, index } };
}
