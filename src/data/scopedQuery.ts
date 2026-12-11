import {
  query,
  where,
  type CollectionReference,
  type DocumentData,
  type Query,
} from 'firebase/firestore';
import { scopeDistributorId, type Scope } from '../lib/scope';

/**
 * Adds where('distributorId', '==', claim) when the scope is a distributor's, so
 * a distributor only ever asks for its own records (the Firestore rules refuse
 * the query otherwise). Owners and managers get the query unchanged.
 */
export function scopedQuery(
  base: CollectionReference<DocumentData> | Query<DocumentData>,
  scope: Scope,
): Query<DocumentData> {
  const distributorId = scopeDistributorId(scope);
  return distributorId === null ? base : query(base, where('distributorId', '==', distributorId));
}
