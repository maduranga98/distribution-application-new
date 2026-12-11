import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth } from '../firebase';
import { isRole, type Role } from '../lib/access';
import { t } from '../lib/i18n';

export type AuthState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | {
      status: 'signed-in';
      user: User;
      /** From Auth custom claims, the only source of identity. */
      companyId: string | null;
      role: Role | null;
      distributorId: string | null;
    }
  | { status: 'error'; message: string };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : t('error.generic');
}

/** The signed-in Firebase user and their custom claims. */
export function useAuthUser(): AuthState {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(
      auth,
      async (user) => {
        if (!user) {
          setState({ status: 'signed-out' });
          return;
        }
        try {
          const { claims } = await user.getIdTokenResult();
          if (!active) return;
          setState({
            status: 'signed-in',
            user,
            companyId: typeof claims.companyId === 'string' ? claims.companyId : null,
            role: isRole(claims.role) ? claims.role : null,
            distributorId: typeof claims.distributorId === 'string' ? claims.distributorId : null,
          });
        } catch (error) {
          if (active) setState({ status: 'error', message: errorMessage(error) });
        }
      },
      (error) => {
        if (active) setState({ status: 'error', message: errorMessage(error) });
      },
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return state;
}
