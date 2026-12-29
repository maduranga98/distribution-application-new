import { t } from '../lib/i18n';
import { Button } from '../ui/Button';

/** The ways out of a start-up screen that cannot continue: try again, or use another login. */
export function SessionActions({ signOut }: { signOut: () => Promise<void> }) {
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <Button onClick={() => window.location.reload()}>{t('session.reload')}</Button>
      <Button variant="secondary" onClick={() => void signOut()}>
        {t('user.signOut')}
      </Button>
    </div>
  );
}
