import { useAuth } from '../../app/auth-context';
import { StatusScreen } from '../../app/StatusScreen';
import { t } from '../../lib/i18n';
import { Button } from '../../ui/Button';

const REP_APP_URL = import.meta.env.VITE_REP_APP_URL;

/** Shown to reps who sign in to the company dashboard. */
export function RepAppPage() {
  const { signOut } = useAuth();
  return (
    <StatusScreen
      title={t('rep.title')}
      description={t('rep.body')}
      action={
        <div className="flex items-center gap-2">
          {REP_APP_URL && (
            <a
              href={REP_APP_URL}
              className="inline-flex h-10 items-center rounded-lg bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700"
            >
              {t('rep.open')}
            </a>
          )}
          <Button variant="secondary" onClick={() => void signOut()}>
            {t('user.signOut')}
          </Button>
        </div>
      }
    />
  );
}
