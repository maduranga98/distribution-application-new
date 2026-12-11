import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query } from 'firebase/firestore';
import { db } from '../firebase';

export type PresenceState =
  /** No company id yet, or the check does not apply. */
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; present: boolean }
  | { status: 'error'; message: string };

type Stored = { key: string; result: PresenceState };

/**
 * Live check that companies/{companyId}/{collectionName} has at least one
 * document, ignoring a document with id `ignoreId` (e.g. the 'self' distributor).
 * Reads one or two documents, never the whole collection.
 */
export function useCollectionPresence(
  companyId: string | null,
  collectionName: string,
  ignoreId?: string,
): PresenceState {
  const [stored, setStored] = useState<Stored | null>(null);
  const key = companyId ? `${companyId}/${collectionName}/${ignoreId ?? ''}` : null;

  useEffect(() => {
    if (!companyId || !key) return;
    const ref = collection(db, 'companies', companyId, collectionName);
    return onSnapshot(
      query(ref, limit(ignoreId ? 2 : 1)),
      (snapshot) => {
        const present = snapshot.docs.some((item) => item.id !== ignoreId);
        setStored({ key, result: { status: 'ready', present } });
      },
      (error) => setStored({ key, result: { status: 'error', message: error.message } }),
    );
  }, [companyId, collectionName, ignoreId, key]);

  if (!key) return { status: 'idle' };
  if (stored?.key !== key) return { status: 'loading' };
  return stored.result;
}
