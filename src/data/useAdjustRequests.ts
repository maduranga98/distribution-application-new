import { useCallback } from 'react';
import { collection, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { isRecord, readDate, readInt, readText } from '../lib/readers';
import { useLiveQuery, type LiveList } from './useLive';

export type AdjustRequestStatus = 'pending' | 'approved' | 'rejected';

export type AdjustRequest = {
  id: string;
  type: string;
  productId: string;
  qty: number;
  fromLocation: string | null;
  toLocation: string | null;
  note: string;
  photoPath: string;
  /** Estimate at cost, in cents. */
  value: number;
  distributorId: string;
  status: AdjustRequestStatus;
  createdByName: string;
  createdAt: Date | null;
  decisionNote: string;
};

function parseRequest(id: string, raw: unknown): AdjustRequest {
  const data = isRecord(raw) ? raw : {};
  const status = data.status === 'approved' || data.status === 'rejected' ? data.status : 'pending';
  const from = readText(data, 'fromLocation');
  const to = readText(data, 'toLocation');
  return {
    id,
    type: readText(data, 'type'),
    productId: readText(data, 'productId'),
    qty: readInt(data, 'qty'),
    fromLocation: from === '' ? null : from,
    toLocation: to === '' ? null : to,
    note: readText(data, 'note'),
    photoPath: readText(data, 'photoPath'),
    value: readInt(data, 'value'),
    distributorId: readText(data, 'distributorId'),
    status,
    createdByName: readText(data, 'createdByName'),
    createdAt: readDate(data, 'createdAt'),
    decisionNote: readText(data, 'decisionNote'),
  };
}

/** Adjustment requests, newest first. A distributor passes its own id; staff pass null. */
export function useAdjustRequests(
  companyId: string | null,
  distributorId: string | null,
): LiveList<AdjustRequest> {
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'stockAdjustRequests');
    return distributorId
      ? query(ref, where('distributorId', '==', distributorId), orderBy('createdAt', 'desc'))
      : query(ref, orderBy('createdAt', 'desc'));
  }, [companyId, distributorId]);
  return useLiveQuery(
    companyId ? `${companyId}/stockAdjustRequests/${distributorId ?? 'all'}` : null,
    createQuery,
    parseRequest,
  );
}
