import { useEffect, useState } from 'react';
import { fetchSignIns } from './teamApi';

export type SignInsState =
  | { status: 'loading' }
  | { status: 'ready'; signIns: ReadonlyMap<string, Date | null> }
  | { status: 'error' };

type Stored = { key: string; result: SignInsState };

/**
 * Last sign-in per user, from the listUserSignIns function (Auth holds it, not
 * Firestore). It is fetched again when `refreshKey` changes, for example after
 * the list of users changed. A failure only leaves the column empty.
 */
export function useUserSignIns(enabled: boolean, refreshKey: string): SignInsState {
  const [stored, setStored] = useState<Stored | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetchSignIns().then(
      (signIns) => {
        if (!cancelled) setStored({ key: refreshKey, result: { status: 'ready', signIns } });
      },
      () => {
        if (!cancelled) setStored({ key: refreshKey, result: { status: 'error' } });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [enabled, refreshKey]);

  if (!enabled || stored?.key !== refreshKey) return { status: 'loading' };
  return stored.result;
}
