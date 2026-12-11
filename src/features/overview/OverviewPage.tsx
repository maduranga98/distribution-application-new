import { useReadySession } from '../../app/session-context';
import { t } from '../../lib/i18n';
import { Card, EmptyState, PageHeader } from '../../ui';
import { SetupChecklistCard } from './SetupChecklistCard';

export function OverviewPage() {
  const { role } = useReadySession();
  const isCompanyStaff = role === 'owner' || role === 'manager';

  return (
    <>
      <PageHeader title={t('nav.overview')} />
      <div className="flex flex-col gap-4">
        {isCompanyStaff && <SetupChecklistCard />}
        <Card>
          <EmptyState
            title={t('page.placeholder.title')}
            description={t('page.placeholder.body')}
          />
        </Card>
      </div>
    </>
  );
}
