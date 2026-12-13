import { Link } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { t } from '../../lib/i18n';
import { scopeDistributorId, scopeFor } from '../../lib/scope';
import { Card, EmptyState, PageHeader } from '../../ui';
import { LoadingBoard } from './LoadingBoard';
import { LoadingList } from './LoadingList';

const linkButton =
  'inline-flex h-10 items-center rounded-lg bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700';

/**
 * Loading: today's vehicles at the top, then every loading sheet with filters.
 * A distributor sees its own; owner and manager see all.
 */
export function LoadingPage() {
  const session = useReadySession();
  const canWrite = useCan('loading.write');
  const scope = scopeFor(session.role, session.distributorId);

  if (!scope) {
    return (
      <>
        <PageHeader title={t('loading.title')} />
        <Card>
          <EmptyState
            title={t('loading.noDistributor.title')}
            description={t('loading.noDistributor.body')}
          />
        </Card>
      </>
    );
  }
  const distributorId = scopeDistributorId(scope);

  return (
    <>
      <PageHeader
        title={t('loading.title')}
        description={t('loading.description')}
        actions={
          canWrite ? (
            <Link to="/loading/new" className={linkButton}>
              {t('loading.new')}
            </Link>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-8">
        <LoadingBoard distributorId={distributorId} />
        <section aria-label={t('loading.list.title')} className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-neutral-900">{t('loading.list.title')}</h2>
          <LoadingList distributorId={distributorId} />
        </section>
      </div>
    </>
  );
}
