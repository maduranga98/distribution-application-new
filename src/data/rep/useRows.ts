import { useEffect, useState } from 'react';
import { onSnapshot, type DocumentData, type Query } from 'firebase/firestore';

export type Row = { id: string; data: DocumentData; pending: boolean };
export type Rows = { rows: Row[]; loading: boolean; error: string | null };

const LOADING: Rows = { rows: [], loading: true, error: null };

/**
 * Live rows of a query, from the device's cache when offline. `pending` marks a
 * document this device wrote that the server has not accepted yet. `key` must
 * change whenever the query would; null waits.
 */
export function useRows(key: string | null, create: () => Query<DocumentData>): Rows {
  const [state, setState] = useState<{ key: string; result: Rows } | null>(null);

  useEffect(() => {
    if (key === null) return;
    return onSnapshot(
      create(),
      { includeMetadataChanges: true },
      (snapshot) =>
        setState({
          key,
          result: {
            loading: false,
            error: null,
            rows: snapshot.docs.map((item) => ({
              id: item.id,
              data: item.data(),
              pending: item.metadata.hasPendingWrites,
            })),
          },
        }),
      (error) => setState({ key, result: { rows: [], loading: false, error: error.message } }),
    );
    // `create` is a new function on every render; `key` says when the query changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return state && state.key === key ? state.result : LOADING;
}
