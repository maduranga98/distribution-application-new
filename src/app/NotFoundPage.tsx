import { Link } from 'react-router-dom';
import { t } from '../lib/i18n';
import { EmptyState } from '../ui/EmptyState';

export function NotFoundPage() {
  return (
    <EmptyState
      title={t('page.notFound.title')}
      description={t('page.notFound.body')}
      action={
        <Link
          to="/"
          className="inline-flex h-10 items-center rounded-lg bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700"
        >
          {t('page.notFound.action')}
        </Link>
      }
    />
  );
}
