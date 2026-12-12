import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from './auth-context';

/** Renders child routes only for platform administrators; everyone else goes to the app. */
export function RequirePlatformAdmin() {
  const { claims } = useAuth();
  if (!claims?.platformAdmin) return <Navigate to="/" replace />;
  return <Outlet />;
}
