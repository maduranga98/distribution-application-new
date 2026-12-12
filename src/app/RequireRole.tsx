import { Navigate, Outlet } from 'react-router-dom';
import type { Role } from '../lib/access';
import { t } from '../lib/i18n';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { useAuth } from './auth-context';
import { StatusScreen } from './StatusScreen';

type RequireRoleProps = {
  roles: readonly Role[];
  /** Where to send signed-in users whose role is not allowed. Defaults to a "not available" page. */
  redirectTo?: string;
};

/**
 * Renders child routes only for the listed roles. Reps are sent to the
 * "Use the rep app" page, and accounts without a company or role see a
 * "no access" screen. Use inside RequireAuth.
 */
export function RequireRole({ roles, redirectTo }: RequireRoleProps) {
  const { claims, signOut } = useAuth();
  const role = claims?.role ?? null;

  // The product owner has no company: their home is the platform console.
  if (claims?.platformAdmin && !claims.companyId) return <Navigate to="/platform" replace />;

  if (!claims?.companyId || !role) {
    return (
      <StatusScreen
        title={t('session.noAccess.title')}
        description={t('session.noAccess.body')}
        action={
          <Button variant="secondary" onClick={() => void signOut()}>
            {t('user.signOut')}
          </Button>
        }
      />
    );
  }
  if (roles.includes(role)) return <Outlet />;
  if (role === 'rep') return <Navigate to="/rep-app" replace />;
  if (redirectTo) return <Navigate to={redirectTo} replace />;
  return <EmptyState title={t('page.forbidden.title')} description={t('page.forbidden.body')} />;
}
