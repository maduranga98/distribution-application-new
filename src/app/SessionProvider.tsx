import { useMemo, type ReactNode } from 'react';
import { useCompany } from '../data/useCompany';
import { DASHBOARD_ROLES } from '../lib/permissions';
import { useAuth } from './auth-context';
import { SessionContext, type Session } from './session-context';

function FirebaseSessionProvider({ children }: { children: ReactNode }) {
  const { user, claims, loading, error, signOut } = useAuth();
  const role = claims?.role ?? null;
  const companyId = claims?.companyId ?? null;
  const hasAccess =
    user !== null && companyId !== null && role !== null && DASHBOARD_ROLES.includes(role);
  const companyState = useCompany(hasAccess ? companyId : null);

  const session = useMemo<Session>(() => {
    if (loading) return { status: 'loading', signOut };
    if (error) return { status: 'error', message: error, signOut };
    if (!user) return { status: 'signed-out' };
    if (!hasAccess || !companyId || !role) return { status: 'no-access', signOut };
    if (companyState.status === 'loading') return { status: 'loading', signOut };
    if (companyState.status === 'error') {
      return { status: 'error', message: companyState.message, signOut };
    }
    return {
      status: 'ready',
      user,
      companyId,
      role,
      distributorId: claims?.distributorId ?? null,
      company: companyState.company,
      signOut,
    };
  }, [loading, error, user, hasAccess, companyId, role, claims, companyState, signOut]);

  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

const DEMO_SESSION: Session = {
  status: 'ready',
  user: { uid: 'demo', email: 'owner@example.com', displayName: 'Demo Owner' },
  companyId: 'demo',
  role: 'owner',
  distributorId: null,
  company: { name: 'Demo Company', mode: 'principal', companySeesShopData: true },
  signOut: () => Promise.resolve(),
};

/** Supplies the dashboard session. VITE_DEMO_SESSION=true skips sign-in (development only). */
export function SessionProvider({ children }: { children: ReactNode }) {
  if (import.meta.env.VITE_DEMO_SESSION === 'true') {
    return <SessionContext.Provider value={DEMO_SESSION}>{children}</SessionContext.Provider>;
  }
  return <FirebaseSessionProvider>{children}</FirebaseSessionProvider>;
}
