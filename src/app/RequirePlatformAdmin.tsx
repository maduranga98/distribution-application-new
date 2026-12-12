import { Navigate, Outlet } from 'react-router-dom';
import { canOpenPlatform } from '../lib/platform';
import { useAuth } from './auth-context';

/**
 * Renders /platform only for users holding the platformAdmin claim. Everyone
 * else, including a company owner, is sent to their own dashboard. The data
 * behind the console is protected separately: its Firestore collections and
 * callables refuse anyone without the claim.
 */
export function RequirePlatformAdmin() {
  const { claims } = useAuth();
  if (!canOpenPlatform(claims)) return <Navigate to="/" replace />;
  return <Outlet />;
}
