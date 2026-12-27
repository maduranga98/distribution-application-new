import { useCallback, useEffect, useState } from 'react';
import { onIdTokenChanged, signOut as firebaseSignOut, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import { isRecord, readText } from '../../lib/readers';
import type { RepIdentity } from '../../lib/repDocs';

type Claims = { companyId: string; role: string; distributorId: string; vehicleId: string };

export type RepSession =
  | { status: 'loading' }
  | { status: 'signed-out' }
  /** Signed in, but not as a rep who can work. */
  | { status: 'blocked'; reason: 'not_rep' | 'inactive' | 'unreadable' }
  | { status: 'ready'; rep: RepIdentity };

const claimsKey = (uid: string) => `rep.claims.${uid}`;

function toClaims(source: unknown): Claims {
  const data = isRecord(source) ? source : {};
  return {
    companyId: readText(data, 'companyId'),
    role: readText(data, 'role'),
    distributorId: readText(data, 'distributorId'),
    vehicleId: readText(data, 'vehicleId'),
  };
}

/**
 * The claims of the signed-in user. Offline, an expired token cannot be
 * refreshed, so the claims of the last good token are kept on the device; the
 * server still checks the real token on every write.
 */
async function loadClaims(user: User): Promise<Claims | null> {
  try {
    const claims = toClaims((await user.getIdTokenResult()).claims);
    localStorage.setItem(claimsKey(user.uid), JSON.stringify(claims));
    return claims;
  } catch {
    const cached = localStorage.getItem(claimsKey(user.uid));
    return cached ? toClaims(JSON.parse(cached)) : null;
  }
}

export function useRepSession(): { session: RepSession; signOut: () => Promise<void> } {
  const [auth_, setAuth] = useState<{ user: User | null; claims: Claims | null } | null>(null);
  const [profile, setProfile] = useState<{
    uid: string;
    active: boolean;
    repCode: string;
    name: string;
  } | null>(null);

  useEffect(
    () =>
      onIdTokenChanged(auth, (user) => {
        if (!user) {
          setAuth({ user: null, claims: null });
          return;
        }
        void loadClaims(user).then((claims) => setAuth({ user, claims }));
      }),
    [],
  );

  // A new vehicle or a changed role reaches the device when it is next online.
  useEffect(() => {
    const refresh = () => void auth.currentUser?.getIdToken(true).catch(() => undefined);
    window.addEventListener('online', refresh);
    if (navigator.onLine) refresh();
    return () => window.removeEventListener('online', refresh);
  }, [auth_?.user?.uid]);

  const uid = auth_?.user?.uid;
  const companyId = auth_?.claims?.companyId;
  const isRep = auth_?.claims?.role === 'rep';

  useEffect(() => {
    if (!uid || !companyId || !isRep) return;
    return onSnapshot(
      doc(db, 'companies', companyId, 'users', uid),
      (snapshot) => {
        const data = snapshot.data() ?? {};
        // A document that is not cached yet says nothing about the account.
        if (!snapshot.exists() && snapshot.metadata.fromCache) return;
        setProfile({
          uid,
          active: snapshot.exists() && data.active !== false,
          repCode: readText(data, 'repCode'),
          name: readText(data, 'displayName'),
        });
      },
      () => setProfile({ uid, active: false, repCode: '', name: '' }),
    );
  }, [uid, companyId, isRep]);

  const signOut = useCallback(() => firebaseSignOut(auth), []);

  let session: RepSession;
  if (auth_ === null) session = { status: 'loading' };
  else if (!auth_.user) session = { status: 'signed-out' };
  else if (!auth_.claims) session = { status: 'blocked', reason: 'unreadable' };
  else if (!isRep || !auth_.claims.distributorId)
    session = { status: 'blocked', reason: 'not_rep' };
  else if (!profile || profile.uid !== auth_.user.uid) session = { status: 'loading' };
  else if (!profile.active || !profile.repCode) session = { status: 'blocked', reason: 'inactive' };
  else {
    session = {
      status: 'ready',
      rep: {
        uid: auth_.user.uid,
        companyId: auth_.claims.companyId,
        distributorId: auth_.claims.distributorId,
        vehicleId: auth_.claims.vehicleId,
        repCode: profile.repCode,
        name: profile.name,
      },
    };
  }
  return { session, signOut };
}
