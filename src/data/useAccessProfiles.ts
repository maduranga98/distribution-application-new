import { useCallback } from 'react';
import { collection, query } from 'firebase/firestore';
import { db } from '../firebase';
import { readAreas, type Area } from '../lib/accessAreas';
import { isRecord, readText } from '../lib/readers';
import { useLiveQuery, type LiveList } from './useLive';

export type AccessProfile = { id: string; name: string; off: Area[] };

function parse(id: string, data: unknown): AccessProfile {
  const source = isRecord(data) ? data : {};
  return { id, name: readText(source, 'name'), off: readAreas(source.off) };
}

/** Live access profiles of the company. A null company id queries nothing. */
export function useAccessProfiles(companyId: string | null): LiveList<AccessProfile> {
  const createQuery = useCallback(
    () => query(collection(db, 'companies', companyId ?? '-', 'accessProfiles')),
    [companyId],
  );
  return useLiveQuery(companyId ? `accessProfiles/${companyId}` : null, createQuery, parse);
}
