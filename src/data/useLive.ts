import { useEffect, useState } from 'react';
import {
  onSnapshot,
  type DocumentData,
  type DocumentReference,
  type Query,
} from 'firebase/firestore';

export type LiveList<T> =
  { status: 'loading' } | { status: 'ready'; rows: T[] } | { status: 'error'; message: string };

export type LiveDoc<T> =
  | { status: 'loading' }
  | { status: 'ready'; value: T }
  | { status: 'missing' }
  | { status: 'error'; message: string };

type Stored<T> = { key: string; result: T };

/**
 * Live documents of a query. `key` identifies the query (null while it cannot
 * run yet, e.g. before the company is known) and must change whenever the
 * query would. `createQuery` and `parse` must be stable (useCallback, or
 * declared at module level).
 */
export function useLiveQuery<T>(
  key: string | null,
  createQuery: () => Query<DocumentData>,
  parse: (id: string, data: DocumentData) => T,
): LiveList<T> {
  const [stored, setStored] = useState<Stored<LiveList<T>> | null>(null);

  useEffect(() => {
    if (key === null) return;
    return onSnapshot(
      createQuery(),
      (snapshot) =>
        setStored({
          key,
          result: {
            status: 'ready',
            rows: snapshot.docs.map((item) => parse(item.id, item.data())),
          },
        }),
      (error) => setStored({ key, result: { status: 'error', message: error.message } }),
    );
  }, [key, createQuery, parse]);

  if (key === null || stored?.key !== key) return { status: 'loading' };
  return stored.result;
}

/** Live single document. Same rules for `key`, `createRef` and `parse`. */
export function useLiveDoc<T>(
  key: string | null,
  createRef: () => DocumentReference<DocumentData>,
  parse: (id: string, data: DocumentData) => T,
): LiveDoc<T> {
  const [stored, setStored] = useState<Stored<LiveDoc<T>> | null>(null);

  useEffect(() => {
    if (key === null) return;
    return onSnapshot(
      createRef(),
      (snapshot) =>
        setStored({
          key,
          result: snapshot.exists()
            ? { status: 'ready', value: parse(snapshot.id, snapshot.data()) }
            : { status: 'missing' },
        }),
      (error) => setStored({ key, result: { status: 'error', message: error.message } }),
    );
  }, [key, createRef, parse]);

  if (key === null || stored?.key !== key) return { status: 'loading' };
  return stored.result;
}
