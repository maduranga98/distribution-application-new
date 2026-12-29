import { createContext, useContext } from 'react';
import type { Company } from '../data/useCompany';
import type { Role } from '../lib/access';
import type { AuthUser } from './auth-context';

export type SessionUser = AuthUser;

export type Session =
  | { status: 'loading'; signOut: () => Promise<void> }
  | { status: 'signed-out' }
  | { status: 'no-access'; signOut: () => Promise<void> }
  | { status: 'error'; message: string; signOut: () => Promise<void> }
  | {
      status: 'ready';
      user: SessionUser;
      companyId: string;
      role: Role;
      distributorId: string | null;
      company: Company;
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
