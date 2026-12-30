/**
 * Monthly targets of a rep and the arithmetic of progress against them. Pure.
 *
 * The company (owner or manager) assigns them; distributors and reps read them.
 *
 * companies/{companyId}/targets/{repId}_{YYYY-MM}             a rep
 * companies/{companyId}/targets/dist_{distributorId}_{YYYY-MM} a distributor, repId ''
 *   { distributorId, repId, month, salesTarget, collectionTarget, visitsTarget?, note }
 * Money is integer LKR cents, progress is basis points (10000 = 100%).
 */

import { isRecord, readInt, readText } from './readers';
import { basisPoints } from './stats';
import { isMonth, previousMonth } from './monthlySales';

export type Target = {
  id: string;
  distributorId: string;
  repId: string;
  month: string;
  salesTarget: number;
  collectionTarget: number;
  /** Shop visits for the month, null when none is set. */
  visitsTarget: number | null;
  note: string;
};

export const MAX_TARGET_CENTS = 100_000_000_000;
export const MAX_VISITS_TARGET = 100_000;
export const MAX_TARGET_NOTE = 300;

/** One target per rep and month. The rules require the document id to be exactly this. */
export function targetId(repId: string, month: string): string {
  return `${repId}_${month}`;
}

/** Who a target is for. `id` is the rep's uid or the distributor's id. */
export type Subject = {
  kind: 'rep' | 'distributor';
  id: string;
  distributorId: string;
  name: string;
};

export function subjectTargetId(subject: Pick<Subject, 'kind' | 'id'>, month: string): string {
  return subject.kind === 'rep' ? targetId(subject.id, month) : `dist_${subject.id}_${month}`;
}

/** The rep or distributor a stored target belongs to. */
export function subjectIdOf(target: Pick<Target, 'repId' | 'distributorId'>): string {
  return target.repId || target.distributorId;
}

export function parseTarget(id: string, raw: unknown): Target {
  const data = isRecord(raw) ? raw : {};
  const visits = data.visitsTarget;
  return {
    id,
    distributorId: readText(data, 'distributorId'),
    repId: readText(data, 'repId'),
    month: readText(data, 'month'),
    salesTarget: readInt(data, 'salesTarget'),
    collectionTarget: readInt(data, 'collectionTarget'),
    visitsTarget: typeof visits === 'number' && Number.isSafeInteger(visits) ? visits : null,
    note: readText(data, 'note'),
  };
}

/** What a rep has achieved in a month. */
export type Achievement = { sales: number; collections: number; visits: number };

/** Progress in basis points; not capped, so 120% reads as 12000. Null when there is no target. */
export function progressBp(actual: number, target: number): number | null {
  return target > 0 ? basisPoints(actual, target) : null;
}

/** The width of a progress bar, 0 to 100 whole percent; an exceeded target fills the bar. */
export function barPercent(bp: number | null): number {
  if (bp === null) return 0;
  return Math.max(0, Math.min(100, Math.floor(bp / 100)));
}

/** One line of the targets grid: the numbers as text the user is typing. */
export type TargetDraft = {
  /** The subject: a rep's uid or a distributor's id. */
  id: string;
  /** Rupees as typed, '' for no target. */
  sales: string;
  collection: string;
  visits: string;
  note: string;
};

export function emptyDraft(id: string): TargetDraft {
  return { id, sales: '', collection: '', visits: '', note: '' };
}

function centsText(cents: number): string {
  if (cents <= 0) return '';
  const rupees = Math.floor(cents / 100);
  const rest = cents % 100;
  return rest === 0 ? String(rupees) : `${rupees}.${String(rest).padStart(2, '0')}`;
}

/** A draft from a stored target. */
export function draftFrom(target: Target): TargetDraft {
  return {
    id: subjectIdOf(target),
    sales: centsText(target.salesTarget),
    collection: centsText(target.collectionTarget),
    visits: target.visitsTarget === null ? '' : String(target.visitsTarget),
    note: target.note,
  };
}

/**
 * "Copy from last month": every draft takes last month's target. Rows that
 * already have a target this month keep it unless `overwrite` is true.
 */
export function copyFromLastMonth(
  ids: readonly string[],
  lastMonth: readonly Target[],
  current: ReadonlyMap<string, TargetDraft>,
  overwrite: boolean,
): Map<string, TargetDraft> {
  const previous = new Map(lastMonth.map((target) => [subjectIdOf(target), target]));
  const next = new Map<string, TargetDraft>();
  for (const id of ids) {
    const existing = current.get(id) ?? emptyDraft(id);
    const has = existing.sales !== '' || existing.collection !== '' || existing.visits !== '';
    const source = previous.get(id);
    next.set(id, !source || (has && !overwrite) ? existing : draftFrom(source));
  }
  return next;
}

export type TargetFields = {
  salesTarget: number;
  collectionTarget: number;
  visitsTarget: number | null;
  note: string;
};

export type DraftResult =
  | { ok: true; empty: true }
  | { ok: true; empty: false; fields: TargetFields }
  | { ok: false; error: 'invalid_amount' | 'invalid_visits' | 'note_too_long' };

/** Rupees typed as "1500" or "1,500.50" to cents; null when not a valid amount. */
export function rupeesToCents(text: string): number | null {
  const clean = text.trim().replace(/,/g, '');
  if (clean === '') return 0;
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0') || '0');
  return cents <= MAX_TARGET_CENTS ? cents : null;
}

/** Validates a draft; a draft with nothing in it is "empty" and is not saved. */
export function readDraft(draft: TargetDraft): DraftResult {
  const sales = rupeesToCents(draft.sales);
  const collection = rupeesToCents(draft.collection);
  if (sales === null || collection === null) return { ok: false, error: 'invalid_amount' };
  const visitsText = draft.visits.trim();
  let visits: number | null = null;
  if (visitsText !== '') {
    if (!/^\d{1,6}$/.test(visitsText)) return { ok: false, error: 'invalid_visits' };
    visits = Number(visitsText);
    if (visits > MAX_VISITS_TARGET) return { ok: false, error: 'invalid_visits' };
  }
  const note = draft.note.trim();
  if (note.length > MAX_TARGET_NOTE) return { ok: false, error: 'note_too_long' };
  if (sales === 0 && collection === 0 && visits === null && note === '') {
    return { ok: true, empty: true };
  }
  return {
    ok: true,
    empty: false,
    fields: { salesTarget: sales, collectionTarget: collection, visitsTarget: visits, note },
  };
}

/** The month before a target month, or '' when the month is malformed. */
export function lastMonthOf(month: string): string {
  return isMonth(month) ? previousMonth(month) : '';
}

// ------------------------------------------------------------ rep performance

export type RepPerformanceInput = {
  repId: string;
  name: string;
  distributorId: string;
  distributorName: string;
  /** From dailyStats byRep for the month. */
  sales: number;
  collections: number;
  billsCount: number;
  returns: number;
  marketReturns: number;
  attendanceDays: number;
  shopsVisited: number;
};

export type RepPerformanceRow = RepPerformanceInput & {
  salesTarget: number;
  collectionTarget: number;
  visitsTarget: number | null;
  salesProgressBp: number | null;
  collectionProgressBp: number | null;
  visitsProgressBp: number | null;
  averageBill: number;
  /** 1 is best; reps with equal sales share a rank. */
  rank: number;
};

/**
 * One row per rep: the month's figures against the rep's target, the average bill,
 * and the rank by sales (equal sales share a rank; the next rank skips, 1,1,3).
 */
export function buildRepPerformance(
  inputs: readonly RepPerformanceInput[],
  targets: readonly Target[],
): RepPerformanceRow[] {
  const byRep = new Map(targets.map((target) => [target.repId, target]));
  const rows = inputs.map((input) => {
    const target = byRep.get(input.repId);
    const salesTarget = target?.salesTarget ?? 0;
    const collectionTarget = target?.collectionTarget ?? 0;
    const visitsTarget = target?.visitsTarget ?? null;
    return {
      ...input,
      salesTarget,
      collectionTarget,
      visitsTarget,
      salesProgressBp: progressBp(input.sales, salesTarget),
      collectionProgressBp: progressBp(input.collections, collectionTarget),
      visitsProgressBp: visitsTarget === null ? null : progressBp(input.shopsVisited, visitsTarget),
      averageBill:
        input.billsCount <= 0
          ? 0
          : Math.floor((input.sales * 2 + input.billsCount) / (2 * input.billsCount)),
      rank: 0,
    };
  });
  const ordered = [...rows].sort((a, b) => b.sales - a.sales || a.name.localeCompare(b.name));
  let rank = 0;
  let last: number | null = null;
  ordered.forEach((row, index) => {
    if (last === null || row.sales !== last) rank = index + 1;
    row.rank = rank;
    last = row.sales;
  });
  return ordered;
}
