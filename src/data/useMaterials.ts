import { useCallback } from 'react';
import { collection, limit, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import {
  parseMaterial,
  parseMaterialBalance,
  type Material,
  type MaterialBalance,
} from '../lib/materials';
import { parseMaterialMovement, type MaterialMovement } from '../lib/materialHistory';
import { useLiveQuery, type LiveList } from './useLive';

/** Most movements read for the history tab. */
export const MATERIAL_HISTORY_LIMIT = 500;

/** Every raw material. Owner, manager and store only. */
export function useMaterials(companyId: string | null): LiveList<Material> {
  const createQuery = useCallback(
    () => collection(db, 'companies', companyId ?? '', 'rawMaterials'),
    [companyId],
  );
  return useLiveQuery(companyId ? `${companyId}/rawMaterials` : null, createQuery, parseMaterial);
}

export function useMaterialBalances(companyId: string | null): LiveList<MaterialBalance> {
  const createQuery = useCallback(
    () => collection(db, 'companies', companyId ?? '', 'materialBalances'),
    [companyId],
  );
  return useLiveQuery(
    companyId ? `${companyId}/materialBalances` : null,
    createQuery,
    parseMaterialBalance,
  );
}

/** The newest movements first. */
export function useMaterialMovements(companyId: string | null): LiveList<MaterialMovement> {
  const createQuery = useCallback(
    () =>
      query(
        collection(db, 'companies', companyId ?? '', 'materialMovements'),
        orderBy('createdAt', 'desc'),
        limit(MATERIAL_HISTORY_LIMIT),
      ),
    [companyId],
  );
  return useLiveQuery(
    companyId ? `${companyId}/materialMovements` : null,
    createQuery,
    parseMaterialMovement,
  );
}
