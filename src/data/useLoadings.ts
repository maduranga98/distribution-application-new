import { useCallback } from 'react';
import {
  Timestamp,
  collection,
  doc,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { startOfDayColombo } from '../lib/dates';
import { parseLoading, type Loading } from '../lib/loading';
import { isRecord, readText } from '../lib/readers';
import { useLiveDoc, useLiveQuery, type LiveDoc, type LiveList } from './useLive';

/** Most loadings read for the list, newest day first. */
export const LOADINGS_LIMIT = 500;

/**
 * Loadings, newest day first. A distributor's query (and a profile tab's) is
 * filtered to one distributor id, which the rules require; company staff pass
 * null for every distributor. Needs the (distributorId, date) index.
 */
export function useLoadings(
  companyId: string | null,
  distributorId: string | null,
): LiveList<Loading> {
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'loadings');
    return distributorId === null
      ? query(ref, orderBy('date', 'desc'), limit(LOADINGS_LIMIT))
      : query(
          ref,
          where('distributorId', '==', distributorId),
          orderBy('date', 'desc'),
          limit(LOADINGS_LIMIT),
        );
  }, [companyId, distributorId]);
  return useLiveQuery(
    companyId ? `${companyId}/loadings/${distributorId ?? 'all'}` : null,
    createQuery,
    parseLoading,
  );
}

/** One loading, live. */
export function useLoading(companyId: string | null, id: string | null): LiveDoc<Loading> {
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'loadings', id ?? ''),
    [companyId, id],
  );
  return useLiveDoc(companyId && id ? `${companyId}/loadings/${id}` : null, createRef, parseLoading);
}

/** The rep ids with attendance on one day (YYYY-MM-DD). */
function parseRepId(_id: string, raw: unknown): string {
  return isRecord(raw) ? readText(raw, 'repId') : '';
}

/** Attendance of one day, live. A distributor passes its own id; staff pass null. */
export function useAttendanceOn(
  companyId: string | null,
  distributorId: string | null,
  date: string,
): LiveList<string> {
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'attendance');
    return distributorId === null
      ? query(ref, where('date', '==', date))
      : query(ref, where('distributorId', '==', distributorId), where('date', '==', date));
  }, [companyId, distributorId, date]);
  return useLiveQuery(
    companyId ? `${companyId}/attendance/${distributorId ?? 'all'}/${date}` : null,
    createQuery,
    parseRepId,
  );
}

/** Day closings made since the start of a day, live: the reps whose day is closed. */
export function useClosingsOn(
  companyId: string | null,
  distributorId: string | null,
  date: string,
): LiveList<string> {
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'dayClosings');
    const since = where('createdAt', '>=', Timestamp.fromDate(startOfDayColombo(date)));
    return distributorId === null
      ? query(ref, since, orderBy('createdAt', 'desc'), limit(200))
      : query(
          ref,
          where('distributorId', '==', distributorId),
          since,
          orderBy('createdAt', 'desc'),
          limit(200),
        );
  }, [companyId, distributorId, date]);
  return useLiveQuery(
    companyId ? `${companyId}/dayClosings/${distributorId ?? 'all'}/${date}` : null,
    createQuery,
    parseRepId,
  );
}

function parseSaleOrigin(_id: string, raw: unknown): string {
  return isRecord(raw) ? readText(raw, 'fromLocation') : '';
}

/** The locations goods were sold from since the start of a day, live (the vehicles that are out). */
export function useSoldOn(
  companyId: string | null,
  distributorId: string | null,
  date: string,
): LiveList<string> {
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'stockMovements');
    const filters = [
      where('type', '==', 'sale'),
      where('createdAt', '>=', Timestamp.fromDate(startOfDayColombo(date))),
    ];
    if (distributorId !== null) filters.unshift(where('distributorId', '==', distributorId));
    return query(ref, ...filters, orderBy('createdAt', 'desc'), limit(500));
  }, [companyId, distributorId, date]);
  return useLiveQuery(
    companyId ? `${companyId}/soldOn/${distributorId ?? 'all'}/${date}` : null,
    createQuery,
    parseSaleOrigin,
  );
}
