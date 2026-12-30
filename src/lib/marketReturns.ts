/**
 * Market returns and claims as the dashboard reads them. A market return is
 * goods collected from a shop that cannot be resold at once; the rep app creates
 * it (status 'collected') and the distributor moves it on through callables:
 * receive, inspect, then claim to the company. Everything but the first write is
 * made by Cloud Functions, so documents are read tolerantly. Money is integer
 * LKR cents and quantities are whole base units.
 */

import type { MessageKey } from './i18n';
import { isRecord, readDate, readInt, readText } from './readers';

export const RETURN_REASONS = [
  'expired',
  'near_expiry',
  'damaged',
  'recalled',
  'unsold',
  'other',
] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

export const RETURN_STATUSES = [
  'collected',
  'received',
  'inspected',
  'claimed',
  'settled',
  'rejected',
] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

export const OUTCOMES = ['resell', 'claim', 'destroy', 'back_to_supplier'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const CLAIM_STATUSES = [
  'submitted',
  'approved',
  'partially_approved',
  'rejected',
  'settled',
] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const MAX_NOTE_LENGTH = 300;

export const REASON_KEYS: Record<ReturnReason, MessageKey> = {
  expired: 'marketReturns.reason.expired',
  near_expiry: 'marketReturns.reason.near_expiry',
  damaged: 'marketReturns.reason.damaged',
  recalled: 'marketReturns.reason.recalled',
  unsold: 'marketReturns.reason.unsold',
  other: 'marketReturns.reason.other',
};

export const RETURN_STATUS_KEYS: Record<ReturnStatus, MessageKey> = {
  collected: 'marketReturns.status.collected',
  received: 'marketReturns.status.received',
  inspected: 'marketReturns.status.inspected',
  claimed: 'marketReturns.status.claimed',
  settled: 'marketReturns.status.settled',
  rejected: 'marketReturns.status.rejected',
};

export const OUTCOME_KEYS: Record<Outcome, MessageKey> = {
  resell: 'marketReturns.outcome.resell',
  claim: 'marketReturns.outcome.claim',
  destroy: 'marketReturns.outcome.destroy',
  back_to_supplier: 'marketReturns.outcome.back_to_supplier',
};

export const CLAIM_STATUS_KEYS: Record<ClaimStatus, MessageKey> = {
  submitted: 'marketReturns.claimStatus.submitted',
  approved: 'marketReturns.claimStatus.approved',
  partially_approved: 'marketReturns.claimStatus.partially_approved',
  rejected: 'marketReturns.claimStatus.rejected',
  settled: 'marketReturns.claimStatus.settled',
};

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

export const isReturnStatus = (value: unknown): value is ReturnStatus =>
  isOneOf(RETURN_STATUSES, value);
export const isReason = (value: unknown): value is ReturnReason => isOneOf(RETURN_REASONS, value);
export const isOutcome = (value: unknown): value is Outcome => isOneOf(OUTCOMES, value);
export const isClaimStatus = (value: unknown): value is ClaimStatus =>
  isOneOf(CLAIM_STATUSES, value);

/** Whether an outcome sends the line into a claim to the company. */
export function isClaimOutcome(outcome: Outcome | null): boolean {
  return outcome === 'claim' || outcome === 'back_to_supplier';
}

// ------------------------------------------------------------------ documents

export type ReturnLine = {
  productId: string;
  name: string;
  qty: number;
  reason: ReturnReason;
  batchNo: string;
  expiryDate: string;
  unitCost: number;
  unitPrice: number;
  /** Quantity received at the warehouse; null until the return is received. */
  receivedQty: number | null;
  outcome: Outcome | null;
  creditAmount: number;
  photoPath: string;
};

export type MarketReturn = {
  id: string;
  returnNo: string;
  distributorId: string;
  repId: string;
  customerId: string;
  vehicleId: string;
  date: string;
  status: ReturnStatus;
  lines: ReturnLine[];
  totalAtCost: number;
  totalAtPrice: number;
  note: string;
  photoPaths: string[];
  creditTotal: number;
  creditNoteNo: string;
  /** The bill the goods were deducted on; the shop is not credited again. */
  billNo: string;
  claimId: string;
  claimNo: string;
  receivedAt: Date | null;
  inspectedAt: Date | null;
  createdAt: Date | null;
};

export type ClaimLine = {
  returnId: string;
  productId: string;
  qty: number;
  reason: ReturnReason;
  batchNo: string;
  unitCost: number;
  claimValue: number;
  /** Set by the company's decision; null until then. */
  approvedQty: number | null;
  approvedValue: number | null;
};

export type MarketClaim = {
  id: string;
  claimNo: string;
  distributorId: string;
  returnIds: string[];
  lines: ClaimLine[];
  totalValue: number;
  status: ClaimStatus;
  note: string;
  submittedAt: Date | null;
  decidedAt: Date | null;
  decisionNote: string;
  /** The company's credit note, once it has decided. */
  creditNoteNo: string;
  approvedValue: number | null;
};

function parseLine(raw: unknown): ReturnLine | null {
  if (!isRecord(raw)) return null;
  const productId = readText(raw, 'productId');
  if (productId === '') return null;
  const received = raw.receivedQty;
  return {
    productId,
    name: readText(raw, 'name'),
    qty: readInt(raw, 'qty'),
    reason: isReason(raw.reason) ? raw.reason : 'other',
    batchNo: readText(raw, 'batchNo'),
    expiryDate: readText(raw, 'expiryDate'),
    unitCost: readInt(raw, 'unitCost'),
    unitPrice: readInt(raw, 'unitPrice'),
    receivedQty: typeof received === 'number' && Number.isSafeInteger(received) ? received : null,
    outcome: isOutcome(raw.outcome) ? raw.outcome : null,
    creditAmount: readInt(raw, 'creditAmount'),
    photoPath: readText(raw, 'photoPath'),
  };
}

function textList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item !== '')
    : [];
}

export function parseMarketReturn(id: string, raw: unknown): MarketReturn {
  const data = isRecord(raw) ? raw : {};
  const lines = Array.isArray(data.lines)
    ? data.lines.map(parseLine).filter((line): line is ReturnLine => line !== null)
    : [];
  return {
    id,
    returnNo: readText(data, 'returnNo') || id,
    distributorId: readText(data, 'distributorId'),
    repId: readText(data, 'repId'),
    customerId: readText(data, 'customerId'),
    vehicleId: readText(data, 'vehicleId'),
    date: readText(data, 'date'),
    status: isReturnStatus(data.status) ? data.status : 'collected',
    lines,
    totalAtCost: readInt(data, 'totalAtCost'),
    totalAtPrice: readInt(data, 'totalAtPrice'),
    note: readText(data, 'note'),
    photoPaths: textList(data.photoPaths),
    creditTotal: readInt(data, 'creditTotal'),
    creditNoteNo: readText(data, 'creditNoteNo'),
    billNo: readText(data, 'billNo'),
    claimId: readText(data, 'claimId'),
    claimNo: readText(data, 'claimNo'),
    receivedAt: readDate(data, 'receivedAt'),
    inspectedAt: readDate(data, 'inspectedAt'),
    createdAt: readDate(data, 'createdAt'),
  };
}

function parseClaimLine(raw: unknown): ClaimLine | null {
  if (!isRecord(raw)) return null;
  const productId = readText(raw, 'productId');
  if (productId === '') return null;
  const whole = (value: unknown): number | null =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
  return {
    returnId: readText(raw, 'returnId'),
    productId,
    qty: readInt(raw, 'qty'),
    reason: isReason(raw.reason) ? raw.reason : 'other',
    batchNo: readText(raw, 'batchNo'),
    unitCost: readInt(raw, 'unitCost'),
    claimValue: readInt(raw, 'claimValue'),
    approvedQty: whole(raw.approvedQty),
    approvedValue: whole(raw.approvedValue),
  };
}

export function parseClaim(id: string, raw: unknown): MarketClaim {
  const data = isRecord(raw) ? raw : {};
  const approved = data.approvedValue;
  return {
    id,
    claimNo: readText(data, 'claimNo') || id,
    distributorId: readText(data, 'distributorId'),
    returnIds: textList(data.returnIds),
    lines: Array.isArray(data.lines)
      ? data.lines.map(parseClaimLine).filter((line): line is ClaimLine => line !== null)
      : [],
    totalValue: readInt(data, 'totalValue'),
    status: isClaimStatus(data.status) ? data.status : 'submitted',
    note: readText(data, 'note'),
    submittedAt: readDate(data, 'submittedAt'),
    decidedAt: readDate(data, 'decidedAt'),
    decisionNote: readText(data, 'decisionNote'),
    creditNoteNo: readText(data, 'creditNoteNo'),
    approvedValue:
      typeof approved === 'number' && Number.isSafeInteger(approved) && approved >= 0
        ? approved
        : null,
  };
}

// ------------------------------------------------------------------- figures

/** Default shop credit for a line: the received quantity (else collected) at its price. */
export function defaultCredit(line: Pick<ReturnLine, 'qty' | 'receivedQty' | 'unitPrice'>): number {
  return (line.receivedQty ?? line.qty) * line.unitPrice;
}

/** Largest credit a line may carry: the received quantity at its price. */
export function maxCredit(line: Pick<ReturnLine, 'qty' | 'receivedQty' | 'unitPrice'>): number {
  return defaultCredit(line);
}

/** Lines whose received quantity is below what the rep collected. */
export function shortLines(lines: readonly ReturnLine[]): ReturnLine[] {
  return lines.filter((line) => line.receivedQty !== null && line.receivedQty < line.qty);
}

/** Lines the distributor still has to decide on (received, no outcome yet). */
export function pendingInspection(lines: readonly ReturnLine[]): ReturnLine[] {
  return lines.filter((line) => (line.receivedQty ?? 0) > 0 && line.outcome === null);
}

/**
 * Stock value, at cost, still sitting in the returns area for this return: what
 * was collected and not yet resold or destroyed. Collected and received returns
 * hold everything; an inspected or claimed return holds only the claim lines.
 */
export function stuckValue(row: MarketReturn): number {
  if (row.status === 'collected') {
    return row.lines.reduce((sum, line) => sum + line.qty * line.unitCost, 0);
  }
  if (row.status === 'received') {
    return row.lines.reduce((sum, line) => sum + (line.receivedQty ?? line.qty) * line.unitCost, 0);
  }
  if (row.status === 'inspected' || row.status === 'claimed') {
    return row.lines
      .filter((line) => isClaimOutcome(line.outcome))
      .reduce((sum, line) => sum + (line.receivedQty ?? 0) * line.unitCost, 0);
  }
  return 0;
}

export function totalStuck(rows: readonly MarketReturn[]): number {
  return rows.reduce((sum, row) => sum + stuckValue(row), 0);
}

export function totals(rows: readonly MarketReturn[]): { atCost: number; atPrice: number } {
  return rows.reduce(
    (sum, row) => ({
      atCost: sum.atCost + row.totalAtCost,
      atPrice: sum.atPrice + row.totalAtPrice,
    }),
    { atCost: 0, atPrice: 0 },
  );
}

/** Open claims: still waiting for the company's decision. */
export function openClaims(claims: readonly MarketClaim[]): MarketClaim[] {
  return claims.filter((claim) => claim.status === 'submitted');
}

export type ReasonTotal = { reason: ReturnReason; atCost: number; qty: number };

/**
 * Value at cost and quantity collected per reason, for the returns dated in a
 * month (YYYY-MM). Reasons with nothing are left out; the largest comes first.
 */
export function monthlyByReason(rows: readonly MarketReturn[], month: string): ReasonTotal[] {
  const sums = new Map<ReturnReason, ReasonTotal>();
  for (const row of rows) {
    if (!row.date.startsWith(month)) continue;
    for (const line of row.lines) {
      const entry = sums.get(line.reason) ?? { reason: line.reason, atCost: 0, qty: 0 };
      entry.atCost += line.qty * line.unitCost;
      entry.qty += line.qty;
      sums.set(line.reason, entry);
    }
  }
  return [...sums.values()].sort((a, b) => b.atCost - a.atCost);
}

// ------------------------------------------------------------------- filters

export type ReturnFilter = {
  date: string;
  repId: string;
  customerId: string;
  reason: ReturnReason | 'all';
};

export const ALL_RETURNS: ReturnFilter = { date: '', repId: '', customerId: '', reason: 'all' };

export function isReturnFiltered(filter: ReturnFilter): boolean {
  return (
    filter.date !== '' || filter.repId !== '' || filter.customerId !== '' || filter.reason !== 'all'
  );
}

export function filterReturns(
  rows: readonly MarketReturn[],
  filter: ReturnFilter,
  status: ReturnStatus | null,
): MarketReturn[] {
  return rows.filter(
    (row) =>
      (status === null || row.status === status) &&
      (filter.date === '' || row.date === filter.date) &&
      (filter.repId === '' || row.repId === filter.repId) &&
      (filter.customerId === '' || row.customerId === filter.customerId) &&
      (filter.reason === 'all' || row.lines.some((line) => line.reason === filter.reason)),
  );
}

/** Return counts per status, for the tab labels. */
export function countByStatus(rows: readonly MarketReturn[]): Record<ReturnStatus, number> {
  const counts: Record<ReturnStatus, number> = {
    collected: 0,
    received: 0,
    inspected: 0,
    claimed: 0,
    settled: 0,
    rejected: 0,
  };
  for (const row of rows) counts[row.status] += 1;
  return counts;
}

/** What the distributor may do next on a return in this status. */
export function returnActions(status: ReturnStatus): { receive: boolean; inspect: boolean } {
  return { receive: status === 'collected', inspect: status === 'received' };
}

// -------------------------------------------------------------------- inspect

export type InspectDraft = {
  outcome: Outcome | '';
  /** Credit in cents; the field is edited in rupees by the form. */
  creditAmount: number;
  photoPath: string;
};

/** The input a draft sends to the inspect function, or a reason it cannot be sent. */
export function inspectInput(
  lines: readonly ReturnLine[],
  drafts: ReadonlyMap<number, InspectDraft>,
):
  | {
      ok: true;
      lines: { index: number; outcome: Outcome; creditAmount: number; photoPath: string }[];
    }
  | { ok: false; reason: 'missing' | 'credit' } {
  const out: { index: number; outcome: Outcome; creditAmount: number; photoPath: string }[] = [];
  for (const [index, line] of lines.entries()) {
    if ((line.receivedQty ?? 0) === 0) continue;
    const draft = drafts.get(index);
    if (!draft || draft.outcome === '') return { ok: false, reason: 'missing' };
    if (
      !Number.isSafeInteger(draft.creditAmount) ||
      draft.creditAmount < 0 ||
      draft.creditAmount > maxCredit(line)
    ) {
      return { ok: false, reason: 'credit' };
    }
    out.push({
      index,
      outcome: draft.outcome,
      creditAmount: draft.creditAmount,
      photoPath: draft.photoPath,
    });
  }
  return { ok: true, lines: out };
}

// ------------------------------------------------------------------------ csv

/** CSV rows: one line per return line. Money in rupees through the caller's formatter. */
export function returnsCsvRows(
  rows: readonly MarketReturn[],
  names: { customer: (id: string) => string; rep: (id: string) => string },
  money: (cents: number) => string,
  labels: { reason: (reason: ReturnReason) => string; status: (status: ReturnStatus) => string },
): (string | number)[][] {
  const out: (string | number)[][] = [];
  for (const row of rows) {
    for (const line of row.lines) {
      out.push([
        row.returnNo,
        row.date,
        names.customer(row.customerId),
        names.rep(row.repId),
        labels.status(row.status),
        line.name || line.productId,
        labels.reason(line.reason),
        line.qty,
        line.receivedQty ?? '',
        money(line.qty * line.unitCost),
        money(line.qty * line.unitPrice),
      ]);
    }
  }
  return out;
}
