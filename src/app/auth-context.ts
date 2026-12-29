import { createContext, useContext } from 'react';
import type { Area } from '../lib/accessAreas';
import type { Role } from '../lib/access';

export type AuthUser = {
  uid: string;
  email: string | null;
  displayName: string | null;
};

/** Identity from Firebase Auth custom claims, the only source of identity. */
export type Claims = {
  companyId: string | null;
  role: Role | null;
  distributorId: string | null;
  vehicleId: string | null;
  /** The product owner. Has no company; uses the platform console at /platform. */
  platformAdmin: boolean;
  /** Areas an access profile has switched off (managers and store users only). */
  off?: readonly Area[];
};

export type AuthValue = {
  /** The signed-in user, or null when signed out or still loading. */
  user: AuthUser | null;
  claims: Claims | null;
  /** True until Firebase has reported the initial sign-in state. */
  loading: boolean;
  /** Set when the sign-in state could not be read. */
  error: string | null;
  signOut: () => Promise<void>;
  /** Forces a new ID token so changed claims take effect. */
  refreshClaims: () => Promise<void>;
};

export const AuthContext = createContext<AuthValue | null>(null);

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}
