import { createContext, useContext } from 'react';
import type { CompanyMode, Role } from '../lib/access';

export type SessionUser = {
  uid: string;
  email: string | null;
  displayName: string | null;
};

export type Session =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'no-access'; signOut: () => Promise<void> }
  | { status: 'error'; message: string }
  | {
      status: 'ready';
      user: SessionUser;
      companyId: string;
      role: Role;
      distributorId: string | null;
      company: { name: string; mode: CompanyMode };
      signOut: () => Promise<void>;
    };

export type ReadySession = Extract<Session, { status: 'ready' }>;

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used inside <SessionProvider>');
  return session;
}

/** For components rendered only once the session is ready (inside the shell). */
export function useReadySession(): ReadySession {
  const session = useSession();
  if (session.status !== 'ready') throw new Error('Session is not ready');
  return session;
}
