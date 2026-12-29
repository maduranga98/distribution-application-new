import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { onIdTokenChanged, signOut as firebaseSignOut } from 'firebase/auth';
import { auth } from '../firebase';
import { useClaimsWatcher } from '../data/useClaimsWatcher';
import { isRole } from '../lib/access';
import { readAreas } from '../lib/accessAreas';
import { t } from '../lib/i18n';
import { AuthContext, type AuthUser, type AuthValue, type Claims } from './auth-context';

type AuthState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'error'; message: string }
  | { status: 'signed-in'; user: AuthUser; claims: Claims; tokenIssuedAt: number };

function stringClaim(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

function parseClaims(claims: Record<string, unknown>): Claims {
  return {
    companyId: stringClaim(claims.companyId),
    role: isRole(claims.role) ? claims.role : null,
    distributorId: stringClaim(claims.distributorId),
    vehicleId: stringClaim(claims.vehicleId),
    platformAdmin: claims.platformAdmin === true,
    off: readAreas(claims.off),
  };
}

function FirebaseAuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  // Fires on sign-in, sign-out and every token refresh, so claims stay current.
  useEffect(() => {
    let latest = 0;
    const unsubscribe = onIdTokenChanged(
      auth,
      async (firebaseUser) => {
        const run = ++latest;
        if (!firebaseUser) {
          setState({ status: 'signed-out' });
          return;
        }
        try {
          const result = await firebaseUser.getIdTokenResult();
          if (run !== latest) return;
          setState({
            status: 'signed-in',
            user: {
              uid: firebaseUser.uid,
              email: firebaseUser.email,
              displayName: firebaseUser.displayName,
            },
            claims: parseClaims(result.claims),
            tokenIssuedAt: Date.parse(result.issuedAtTime),
          });
        } catch (error) {
          if (run === latest) {
            setState({
              status: 'error',
              message: error instanceof Error ? error.message : t('error.generic'),
            });
          }
        }
      },
      (error) => setState({ status: 'error', message: error.message }),
    );
    return unsubscribe;
  }, []);

  const signOut = useCallback(() => firebaseSignOut(auth), []);

  const refreshClaims = useCallback(async () => {
    // Forcing a refresh makes onIdTokenChanged deliver the new claims.
    await auth.currentUser?.getIdToken(true);
  }, []);

  const onClaimsChanged = useCallback(() => {
    void refreshClaims().catch(() => undefined);
  }, [refreshClaims]);

  const onDeactivated = useCallback(() => {
    void signOut().catch(() => undefined);
  }, [signOut]);

  const signedIn = state.status === 'signed-in' ? state : null;
  useClaimsWatcher({
    uid: signedIn?.user.uid ?? null,
    companyId: signedIn?.claims.companyId ?? null,
    tokenIssuedAt: signedIn?.tokenIssuedAt ?? null,
    onClaimsChanged,
    onDeactivated,
  });

  const value = useMemo<AuthValue>(
    () => ({
      user: signedIn?.user ?? null,
      claims: signedIn?.claims ?? null,
      loading: state.status === 'loading',
      error: state.status === 'error' ? state.message : null,
      signOut,
      refreshClaims,
    }),
    [signedIn, state, signOut, refreshClaims],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

const DEMO_AUTH: AuthValue = {
  user: { uid: 'demo', email: 'owner@example.com', displayName: 'Demo Owner' },
  claims: {
    companyId: 'demo',
    role: 'owner',
    distributorId: null,
    vehicleId: null,
    platformAdmin: false,
  },
  loading: false,
  error: null,
  signOut: () => Promise.resolve(),
  refreshClaims: () => Promise.resolve(),
};

/** Supplies the signed-in user and claims. VITE_DEMO_SESSION=true skips sign-in (development only). */
export function AuthProvider({ children }: { children: ReactNode }) {
  if (import.meta.env.VITE_DEMO_SESSION === 'true') {
    return <AuthContext.Provider value={DEMO_AUTH}>{children}</AuthContext.Provider>;
  }
  return <FirebaseAuthProvider>{children}</FirebaseAuthProvider>;
}
