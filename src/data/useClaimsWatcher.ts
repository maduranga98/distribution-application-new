import { useEffect } from 'react';
import { doc, onSnapshot, Timestamp } from 'firebase/firestore';
import { db } from '../firebase';

type ClaimsWatcherOptions = {
  uid: string | null;
  companyId: string | null;
  /** When the current ID token was issued (ms since epoch). */
  tokenIssuedAt: number | null;
  /** Called when the user's claims changed after the token was issued. */
  onClaimsChanged: () => void;
  /** Called when the account was deactivated. */
  onDeactivated: () => void;
};

/**
 * Watches companies/{companyId}/users/{uid}. Functions stamp claimsUpdatedAt
 * whenever they change a user's claims; if that is newer than the current ID
 * token the token is refreshed. A deactivated account is signed out.
 */
export function useClaimsWatcher({
  uid,
  companyId,
  tokenIssuedAt,
  onClaimsChanged,
  onDeactivated,
}: ClaimsWatcherOptions): void {
  useEffect(() => {
    if (!uid || !companyId || tokenIssuedAt === null) return;
    return onSnapshot(
      doc(db, 'companies', companyId, 'users', uid),
      (snapshot) => {
        if (snapshot.get('active') === false) {
          onDeactivated();
          return;
        }
        const stamp: unknown = snapshot.get('claimsUpdatedAt');
        if (stamp instanceof Timestamp && stamp.toMillis() > tokenIssuedAt) onClaimsChanged();
      },
      // The listener is a convenience; a denied or offline read must not break sign-in.
      () => undefined,
    );
  }, [uid, companyId, tokenIssuedAt, onClaimsChanged, onDeactivated]);
}
