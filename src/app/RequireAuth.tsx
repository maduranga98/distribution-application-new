import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { t } from '../lib/i18n';
import { Button } from '../ui/Button';
import { useAuth } from './auth-context';
import { StatusScreen } from './StatusScreen';

/** Renders child routes only for signed-in users; everyone else goes to /login. */
export function RequireAuth() {
  const { user, loading, error, signOut } = useAuth();
  const location = useLocation();

  if (loading) return <StatusScreen loading={t('session.loading')} />;
  if (error) {
    return (
      <StatusScreen
        title={t('session.error.title')}
        description={error}
        action={
          <Button variant="secondary" onClick={() => void signOut()}>
            {t('user.signOut')}
          </Button>
        }
      />
    );
  }
  if (!user) {
    return (
      <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />
    );
  }
  return <Outlet />;
}

/** Renders child routes only for signed-out visitors; signed-in users go to the app. */
export function GuestOnly() {
  const { user, loading } = useAuth();
  if (loading) return <StatusScreen loading={t('session.loading')} />;
  if (user) return <Navigate to="/" replace />;
  return <Outlet />;
}
