import { distributorLocation, returnsLocation } from '../stock/locations';
import { isClaimOutcome, type Outcome, type ReturnLine, type ReturnReason } from './model';

/**
 * Pure planning for market returns: what each inspection outcome does to stock
 * and to the shop's balance, and what a claim carries. Nothing here reads or
 * writes Firestore.
 *
 * Per line, with R = the quantity received (not the quantity collected), the
 * stock sits in the returns area ret_{distributorId} until inspected:
 *   resell            R  ret_ -> dist_   two adjustments: out of ret_, into dist_
 *                                         (an adjustment has exactly one location)
 *   claim             R  stays in ret_, joins a claim
 *   back_to_supplier  R  stays in ret_, joins a claim (same as claim)
 *   destroy           R  writeoff from ret_, with a photo above the approval value
 * Stock and price are integers, so a line's cost is qty * unitCost in cents.
 */

export type ReturnMovementData = {
  type: 'adjustment' | 'writeoff';
  productId: string;
  qty: number;
  fromLocation: string | null;
  toLocation: string | null;
  refType: 'marketReturn' | 'marketClaim';
  refId: string;
  refNo: string;
  note: string;
  createdBy: string;
  distributorId: string;
};
export type ReturnMovement = { id: string; data: ReturnMovementData };

export type LineInput = {
  index: number;
  outcome: Outcome;
  creditAmount?: number;
  photoPath?: string;
};

export type InspectFailure =
  | { code: 'not_received'; index: number }
  | { code: 'missing_line'; index: number }
  | { code: 'duplicate_line'; index: number }
  | { code: 'bad_credit'; index: number }
  | { code: 'photo_required'; index: number };

export type InspectPlan =
  | {
      ok: true;
      lines: ReturnLine[];
      movements: ReturnMovement[];
      /** Total shop credit, cents. */
      credit: number;
      claimLines: number;
    }
  | { ok: false; failure: InspectFailure };

/** Credit offered for a line by default: the received quantity at the invoice price. */
export function defaultCredit(line: Pick<ReturnLine, 'qty' | 'receivedQty' | 'unitPrice'>): number {
  return (line.receivedQty ?? line.qty) * line.unitPrice;
}

/** What a line cost, in cents, for a quantity. */
export function valueAtCost(qty: number, unitCost: number): number {
  return qty * unitCost;
}

export function movementId(
  returnId: string,
  index: number,
  leg: 'out' | 'in' | 'writeoff',
): string {
  return `mr_${returnId}_${index}_${leg}`;
}

/**
 * Applies the received quantities. A line not listed is taken as received in
 * full. Returns null when a quantity is out of range (negative or above what
 * was collected).
 */
export function applyReceipt(
  lines: readonly ReturnLine[],
  received: ReadonlyMap<number, number>,
): { lines: ReturnLine[]; shortLines: number } | null {
  let shortLines = 0;
  const next: ReturnLine[] = [];
  for (const [index, line] of lines.entries()) {
    const qty = received.get(index) ?? line.qty;
    if (!Number.isSafeInteger(qty) || qty < 0 || qty > line.qty) return null;
    if (qty < line.qty) shortLines += 1;
    next.push({ ...line, receivedQty: qty });
  }
  return { lines: next, shortLines };
}

export function planInspection(params: {
  returnId: string;
  distributorId: string;
  lines: readonly ReturnLine[];
  inputs: readonly LineInput[];
  actor: string;
  /** The return's number, kept on each movement. */
  returnNo?: string;
  /** settings.stockAdjustApprovalValue in cents; 0 means no limit. */
  approvalValue: number;
}): InspectPlan {
  const { returnId, distributorId, lines, inputs, actor, approvalValue } = params;
  const returnNo = params.returnNo ?? returnId;
  const byIndex = new Map<number, LineInput>();
  for (const input of inputs) {
    if (byIndex.has(input.index)) return fail({ code: 'duplicate_line', index: input.index });
    byIndex.set(input.index, input);
  }
  const warehouse = distributorLocation(distributorId);
  const returns = returnsLocation(distributorId);
  const movements: ReturnMovement[] = [];
  const next: ReturnLine[] = [];
  let credit = 0;
  let claimLines = 0;

  for (const [index, line] of lines.entries()) {
    const received = line.receivedQty;
    if (received === null) return fail({ code: 'not_received', index });
    // A line with nothing received has no stock to decide about.
    if (received === 0) {
      next.push({ ...line, outcome: null, creditAmount: 0 });
      continue;
    }
    const input = byIndex.get(index);
    if (!input) return fail({ code: 'missing_line', index });

    const maxCredit = received * line.unitPrice;
    const lineCredit = input.creditAmount ?? maxCredit;
    if (!Number.isSafeInteger(lineCredit) || lineCredit < 0 || lineCredit > maxCredit) {
      return fail({ code: 'bad_credit', index });
    }
    const base = {
      productId: line.productId,
      qty: received,
      refType: 'marketReturn' as const,
      refId: returnId,
      refNo: returnNo,
      createdBy: actor,
      distributorId,
    };
    let photoPath = '';
    if (input.outcome === 'resell') {
      movements.push({
        id: movementId(returnId, index, 'out'),
        data: {
          ...base,
          type: 'adjustment',
          fromLocation: returns,
          toLocation: null,
          note: 'returns inspection',
        },
      });
      movements.push({
        id: movementId(returnId, index, 'in'),
        data: {
          ...base,
          type: 'adjustment',
          fromLocation: null,
          toLocation: warehouse,
          note: 'returns inspection',
        },
      });
    } else if (input.outcome === 'destroy') {
      photoPath = input.photoPath ?? '';
      if (
        photoPath === '' &&
        approvalValue > 0 &&
        valueAtCost(received, line.unitCost) > approvalValue
      ) {
        return fail({ code: 'photo_required', index });
      }
      movements.push({
        id: movementId(returnId, index, 'writeoff'),
        data: {
          ...base,
          type: 'writeoff',
          fromLocation: returns,
          toLocation: null,
          note: `returns destroyed: ${line.reason}`,
        },
      });
    } else {
      claimLines += 1;
    }
    credit += lineCredit;
    next.push({ ...line, outcome: input.outcome, creditAmount: lineCredit, photoPath });
  }
  // An input for a line that does not exist is a malformed request.
  for (const index of byIndex.keys()) {
    if (index < 0 || index >= lines.length) return fail({ code: 'missing_line', index });
  }
  return { ok: true, lines: next, movements, credit, claimLines };
}

function fail(failure: InspectFailure): InspectPlan {
  return { ok: false, failure };
}

// -------------------------------------------------------------------- claims

export type ClaimLine = {
  returnId: string;
  productId: string;
  qty: number;
  reason: ReturnReason;
  batchNo: string;
  unitCost: number;
  claimValue: number;
};

export type ClaimableReturn = { id: string; lines: readonly ReturnLine[] };

/** The lines of inspected returns marked claim or back_to_supplier, at cost. */
export function claimLinesOf(returns: readonly ClaimableReturn[]): ClaimLine[] {
  const out: ClaimLine[] = [];
  for (const item of returns) {
    for (const line of item.lines) {
      const qty = line.receivedQty ?? 0;
      if (qty > 0 && isClaimOutcome(line.outcome)) {
        out.push({
          returnId: item.id,
          productId: line.productId,
          qty,
          reason: line.reason,
          batchNo: line.batchNo,
          unitCost: line.unitCost,
          claimValue: valueAtCost(qty, line.unitCost),
        });
      }
    }
  }
  return out;
}

export function claimTotal(lines: readonly ClaimLine[]): number {
  return lines.reduce((sum, line) => sum + line.claimValue, 0);
}
