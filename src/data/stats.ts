import { useCallback, useMemo } from 'react';
import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  where,
  type DocumentData,
  type Query,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { Scope } from '../lib/scope';
import { parseStatsDay, type StatsDay } from '../lib/stats';
import { isRecord, readInt } from '../lib/readers';
import { useLiveDoc, useLiveQuery, type LiveDoc, type LiveList } from './useLive';

/**
 * Reads of the precomputed statistics. Documents are written only by the
 * stats Cloud Functions; each query here is a date range on one scope, so it
 * reads at most one document per day.
 */

/** Whose numbers: the whole company, or one distributor. */
export type StatsTarget =
  | { kind: 'company' }
  /** `own` is true for a signed-in distributor, whose query must also name its own id for the rules. */
  | { kind: 'distributor'; id: string; own: boolean };

/** The target for a user's scope and an optional distributor chosen by company staff. */
export function statsTarget(scope: Scope, chosenDistributorId = ''): StatsTarget {
  if (scope.kind === 'distributor')
    return { kind: 'distributor', id: scope.distributorId, own: true };
  return chosenDistributorId === ''
    ? { kind: 'company' }
    : { kind: 'distributor', id: chosenDistributorId, own: false };
}

export function targetKey(target: StatsTarget): string {
  return target.kind === 'company' ? 'company' : `d_${target.id}${target.own ? '!' : ''}`;
}

/** The documents of `target` from `from` to `to` (YYYY-MM-DD, inclusive), oldest first. */
export function statsQuery(
  companyId: string,
  target: StatsTarget,
  from: string,
  to: string,
): Query<DocumentData> {
  const ref = collection(db, 'companies', companyId, 'dailyStats');
  const range = [
    where('date', '>=', from),
    where('date', '<=', to),
    orderBy('date', 'asc'),
  ] as const;
  if (target.kind === 'company') return query(ref, where('scope', '==', 'company'), ...range);
  const scope = where('scope', '==', `d_${target.id}`);
  return target.own
    ? query(ref, where('distributorId', '==', target.id), scope, ...range)
    : query(ref, scope, ...range);
}

const parseDay = (id: string, data: DocumentData): StatsDay => parseStatsDay(id, data);

/** One-time read of a range, for reports. */
export async function loadStatsDays(
  companyId: string,
  target: StatsTarget,
  from: string,
  to: string,
): Promise<StatsDay[]> {
  const snapshot = await getDocs(statsQuery(companyId, target, from, to));
  return snapshot.docs.map((item) => parseDay(item.id, item.data()));
}

/** Live range, for the overview, so today's figures move as sales are made. */
export function useStatsDays(
  companyId: string | null,
  target: StatsTarget | null,
  from: string,
  to: string,
): LiveList<StatsDay> {
  const createQuery = useCallback(
    () => statsQuery(companyId ?? '', target ?? { kind: 'company' }, from, to),
    [companyId, target, from, to],
  );
  return useLiveQuery(
    companyId && target ? `${companyId}/stats/${targetKey(target)}/${from}/${to}` : null,
    createQuery,
    parseDay,
  );
}

export type StatsTotals = {
  /** What shops owe, cents. */
  shopReceivable: number;
  /** What distributors owe the company, cents. */
  distributorReceivable: number;
};

function parseTotals(_id: string, raw: unknown): StatsTotals {
  const data = isRecord(raw) ? raw : {};
  return {
    shopReceivable: readInt(data, 'shopReceivable'),
    distributorReceivable: readInt(data, 'distributorReceivable'),
  };
}

/** Live running totals of what is owed, for the company or one distributor. */
export function useStatsTotals(
  companyId: string | null,
  target: StatsTarget | null,
): LiveDoc<StatsTotals> {
  const docId = target === null ? '' : target.kind === 'company' ? 'company' : `d_${target.id}`;
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'statsTotals', docId),
    [companyId, docId],
  );
  const live = useLiveDoc(
    companyId && target ? `${companyId}/statsTotals/${docId}` : null,
    createRef,
    parseTotals,
  );
  // Before any balance has changed there is no document: that means nothing is owed.
  return useMemo<LiveDoc<StatsTotals>>(
    () =>
      live.status === 'missing'
        ? { status: 'ready', value: { shopReceivable: 0, distributorReceivable: 0 } }
        : live,
    [live],
  );
}
