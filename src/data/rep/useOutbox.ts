import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { doc, getDocFromServer, waitForPendingWrites } from 'firebase/firestore';
import { db } from '../../firebase';
import { markEntry, readOutbox, subscribeOutbox, type OutboxEntry } from './outbox';

/**
 * The device's writes and whether the server has them. After a restart the
 * promises of earlier writes are gone, so once everything queued has been
 * answered, each entry still marked pending is looked up on the server: a
 * document that is not there was refused.
 */
export function useOutbox(uid: string): OutboxEntry[] {
  const entries = useSyncExternalStore(
    subscribeOutbox,
    useCallback(() => readOutbox(uid), [uid]),
  );

  useEffect(() => {
    let stopped = false;
    async function reconcile() {
      if (!navigator.onLine) return;
      await waitForPendingWrites(db);
      for (const entry of readOutbox(uid).filter((e) => e.status === 'pending')) {
        if (stopped) return;
        // A rep cannot read market returns back; an answered write counts as sent.
        if (entry.path.includes('/marketReturns/')) {
          markEntry(uid, entry.path, 'sent');
          continue;
        }
        try {
          const snapshot = await getDocFromServer(doc(db, entry.path));
          markEntry(uid, entry.path, snapshot.exists() ? 'sent' : 'failed');
        } catch {
          // Unreachable, or not readable yet: try again next time.
        }
      }
    }
    const run = () => void reconcile().catch(() => undefined);
    run();
    window.addEventListener('online', run);
    return () => {
      stopped = true;
      window.removeEventListener('online', run);
    };
  }, [uid]);

  return entries;
}
