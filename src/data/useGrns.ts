import { useCallback } from 'react';
import { collection, doc, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { DISTRIBUTOR_VISIBLE_STATUSES, parseGrn, type Grn } from '../lib/grn';
import { useLiveDoc, useLiveQuery, type LiveDoc, type LiveList } from './useLive';

/** Most GRNs read for the list, newest first. */
export const GRNS_LIMIT = 500;

export type GrnScope = {
  /** The caller's distributor, or null for company staff, who see every GRN. */
  distributorId: string | null;
  /** Direct-mode companies let the distributor see its own drafts. */
  direct: boolean;
};

/**
 * GRNs, newest first. A distributor's query is filtered to its own id, and in a
 * principal company to the statuses it may read (the rules refuse a query that
 * could return a draft). Needs the composite indexes in firestore.indexes.json.
 */
export function useGrns(companyId: string | null, scope: GrnScope): LiveList<Grn> {
  const { distributorId, direct } = scope;
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'grns');
    if (distributorId === null) {
      return query(ref, orderBy('createdAt', 'desc'), limit(GRNS_LIMIT));
    }
    return direct
      ? query(
          ref,
          where('distributorId', '==', distributorId),
          orderBy('createdAt', 'desc'),
          limit(GRNS_LIMIT),
        )
      : query(
          ref,
          where('distributorId', '==', distributorId),
          where('status', 'in', [...DISTRIBUTOR_VISIBLE_STATUSES]),
          orderBy('createdAt', 'desc'),
          limit(GRNS_LIMIT),
        );
  }, [companyId, distributorId, direct]);
  return useLiveQuery(
    companyId
      ? `${companyId}/grns/${distributorId ?? 'all'}/${direct ? 'direct' : 'principal'}`
      : null,
    createQuery,
    parseGrn,
  );
}

/** One GRN, live. */
export function useGrn(companyId: string | null, id: string | null): LiveDoc<Grn> {
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'grns', id ?? ''),
    [companyId, id],
  );
  return useLiveDoc(companyId && id ? `${companyId}/grns/${id}` : null, createRef, parseGrn);
}
