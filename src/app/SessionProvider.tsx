import { useMemo, type ReactNode } from 'react';
import { signOut as firebaseSignOut } from 'firebase/auth';
import { auth } from '../firebase';
import { useAuthUser } from '../data/useAuthUser';
import { useCompany } from '../data/useCompany';
import { SessionContext, type Session } from './session-context';

function FirebaseSessionProvider({ children }: { children: ReactNode }) {
  const authState = useAuthUser();
  const signedIn = authState.status === 'signed-in' ? authState : null;
  const hasAccess =
    signedIn !== null &&
    signedIn.companyId !== null &&
    signedIn.role !== null &&
    signedIn.role !== 'rep';
  const companyState = useCompany(hasAccess ? signedIn.companyId : null);

  const session = useMemo<Session>(() => {
    const signOut = () => firebaseSignOut(auth);
    if (authState.status === 'loading') return { status: 'loading' };
    if (authState.status === 'signed-out') return { status: 'signed-out' };
    if (authState.status === 'error') return { status: 'error', message: authState.message };
    if (!hasAccess || !authState.companyId || !authState.role) {
      return { status: 'no-access', signOut };
    }
    if (companyState.status === 'loading') return { status: 'loading' };
    if (companyState.status === 'error') return { status: 'error', message: companyState.message };
    return {
      status: 'ready',
      user: {
        uid: authState.user.uid,
        email: authState.user.email,
        displayName: authState.user.displayName,
      },
      companyId: authState.companyId,
      role: authState.role,
      distributorId: authState.distributorId,
      company: companyState.company,
      signOut,
    };
  }, [authState, hasAccess, companyState]);

  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

const DEMO_SESSION: Session = {
  status: 'ready',
  user: { uid: 'demo', email: 'owner@example.com', displayName: 'Demo Owner' },
  companyId: 'demo',
  role: 'owner',
  distributorId: null,
  company: { name: 'Demo Company', mode: 'principal' },
  signOut: () => Promise.resolve(),
};

/** Supplies the session. VITE_DEMO_SESSION=true skips sign-in (development only). */
export function SessionProvider({ children }: { children: ReactNode }) {
  if (import.meta.env.VITE_DEMO_SESSION === 'true') {
    return <SessionContext.Provider value={DEMO_SESSION}>{children}</SessionContext.Provider>;
  }
  return <FirebaseSessionProvider>{children}</FirebaseSessionProvider>;
}
