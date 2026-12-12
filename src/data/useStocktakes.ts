import { useCallback } from 'react';
import {
  FieldPath,
  collection,
  doc,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { isRecord, readDate, readInt, readText } from '../lib/readers';
import { applyCounts, type StocktakeLine, type StocktakeStatus } from '../lib/stocktake';
import { useLiveDoc, useLiveQuery, type LiveDoc, type LiveList } from './useLive';

export type Stocktake = {
  id: string;
  distributorId: string;
  location: string;
  /** 'all' or a category id. */
  scope: string;
  status: StocktakeStatus;
  startedBy: string;
  startedAt: Date | null;
  /** Frozen at the start, with the live counts applied (or the final result once finished). */
  lines: StocktakeLine[];
  /** Posted difference per product; present once finished. */
  differences: Record<string, number>;
  /** Value of a count waiting for approval, in cents. */
  reviewValue: number;
};

const STATUSES: readonly StocktakeStatus[] = ['counting', 'review', 'finished', 'cancelled'];

function parseLines(raw: unknown): StocktakeLine[] {
  if (!Array.isArray(raw)) return [];
  const lines: StocktakeLine[] = [];
  for (const item of raw as unknown[]) {
    if (!isRecord(item)) continue;
    const productId = readText(item, 'productId');
    if (productId === '') continue;
    const counted = item.counted;
    lines.push({
      productId,
      expected: readInt(item, 'expected'),
      counted: typeof counted === 'number' ? counted : null,
    });
  }
  return lines;
}

export function parseStocktake(id: string, raw: unknown): Stocktake {
  const data = isRecord(raw) ? raw : {};
  const status = STATUSES.find((value) => value === data.status) ?? 'counting';
  const counts: Record<string, number | null> = {};
  if (isRecord(data.counts)) {
    for (const [key, value] of Object.entries(data.counts)) {
      counts[key] = typeof value === 'number' ? value : null;
    }
  }
  const differences: Record<string, number> = {};
  if (Array.isArray(data.lines)) {
    for (const item of data.lines as unknown[]) {
      if (isRecord(item) && typeof item.difference === 'number') {
        differences[readText(item, 'productId')] = item.difference;
      }
    }
  }
  return {
    id,
    distributorId: readText(data, 'distributorId'),
    location: readText(data, 'location'),
    scope: readText(data, 'scope') || 'all',
    status,
    startedBy: readText(data, 'startedBy'),
    startedAt: readDate(data, 'startedAt'),
    lines: applyCounts(parseLines(data.lines), counts),
    differences,
    reviewValue: readInt(data, 'reviewValue'),
  };
}

/** Stocktakes, newest first. A distributor must pass its own id (the rules need the filter). */
export function useStocktakes(
  companyId: string | null,
  distributorId: string | null,
): LiveList<Stocktake> {
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'stocktakes');
    return distributorId
      ? query(ref, where('distributorId', '==', distributorId), orderBy('startedAt', 'desc'))
      : query(ref, orderBy('startedAt', 'desc'));
  }, [companyId, distributorId]);
  return useLiveQuery(
    companyId ? `${companyId}/stocktakes/${distributorId ?? 'all'}` : null,
    createQuery,
    parseStocktake,
  );
}

export function useStocktake(companyId: string | null, id: string): LiveDoc<Stocktake> {
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'stocktakes', id),
    [companyId, id],
  );
  return useLiveDoc(companyId ? `${companyId}/stocktakes/${id}` : null, createRef, parseStocktake);
}

/**
 * Saves counts that changed: one dotted-path update touching only those
 * products, so a phone and a laptop counting at the same time do not overwrite
 * each other's lines. A null clears a count ("not counted").
 */
export async function saveCounts(
  companyId: string,
  stocktakeId: string,
  changes: Readonly<Record<string, number | null>>,
): Promise<void> {
  const entries = Object.entries(changes);
  if (entries.length === 0) return;
  const args: unknown[] = [];
  for (const [productId, value] of entries) args.push(new FieldPath('counts', productId), value);
  const [first, second, ...rest] = args;
  await updateDoc(
    doc(db, 'companies', companyId, 'stocktakes', stocktakeId),
    first as FieldPath,
    second,
    ...rest,
    'updatedAt',
    serverTimestamp(),
  );
}
