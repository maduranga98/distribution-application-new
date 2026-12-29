import { useCallback } from 'react';
import { collection, limit, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import { parseProduction, parseRecipe, type Production, type Recipe } from '../lib/recipes';
import { useLiveQuery, type LiveList } from './useLive';

/** Most production entries read for the history. */
export const PRODUCTION_LIMIT = 500;

/** Every recipe; the document id is the product id. Owner, manager and store only. */
export function useRecipes(companyId: string | null): LiveList<Recipe> {
  const createQuery = useCallback(
    () => collection(db, 'companies', companyId ?? '', 'recipes'),
    [companyId],
  );
  return useLiveQuery(companyId ? `${companyId}/recipes` : null, createQuery, parseRecipe);
}

/** The newest production first. */
export function useProductions(companyId: string | null): LiveList<Production> {
  const createQuery = useCallback(
    () =>
      query(
        collection(db, 'companies', companyId ?? '', 'productions'),
        orderBy('createdAt', 'desc'),
        limit(PRODUCTION_LIMIT),
      ),
    [companyId],
  );
  return useLiveQuery(companyId ? `${companyId}/productions` : null, createQuery, parseProduction);
}
