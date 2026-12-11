import { Link } from 'react-router-dom';
import { t } from '../lib/i18n';
import { EmptyState } from '../ui/EmptyState';

export function NotFoundScreen() {
  return (
    <EmptyState
      title={t('screen.notFound.title')}
      description={t('screen.notFound.body')}
      action={
        <Link
          to="/"
          className="inline-flex min-h-11 items-center rounded-xl bg-accent-600 px-4 font-medium text-white"
        >
          {t('screen.notFound.action')}
        </Link>
      }
    />
  );
}
