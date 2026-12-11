import { useCallback } from 'react';
import { Timestamp, collection, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { endOfDayColombo, startOfDayColombo } from '../lib/dates';
import { parseSmsLog, type SmsLogEntry } from '../lib/smsLog';
import { useLiveQuery, type LiveList } from './useLive';

/** Most messages read for one period, newest first. */
export const SMS_LOG_LIMIT = 1000;

/**
 * The SMS log for an inclusive range of Colombo dates (YYYY-MM-DD), newest
 * first. Status and distributor are filtered in the page, so no composite
 * index is needed. Owner and manager only (the rules refuse everyone else).
 */
export function useSmsLog(
  companyId: string | null,
  from: string,
  to: string,
): LiveList<SmsLogEntry> {
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'smsLog');
    return query(
      ref,
      where('createdAt', '>=', Timestamp.fromDate(startOfDayColombo(from))),
      where('createdAt', '<=', Timestamp.fromDate(endOfDayColombo(to))),
      orderBy('createdAt', 'desc'),
      limit(SMS_LOG_LIMIT),
    );
  }, [companyId, from, to]);
  return useLiveQuery(
    companyId ? `${companyId}/smsLog/${from}/${to}` : null,
    createQuery,
    parseSmsLog,
  );
}
