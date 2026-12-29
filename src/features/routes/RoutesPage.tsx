import { useSearchParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { customerAccess } from '../../lib/customerAccess';
import { t } from '../../lib/i18n';
import { EmptyState, PageHeader, Tabs, type TabItem } from '../../ui';
import { RoutesTab } from '../team/RoutesTab';
import { useTeamData } from '../team/useTeamData';
import { VisitsTab } from './VisitsTab';

/**
 * The daily route plan: what reps visited and missed, and the routes themselves.
 * Visits name shops, so company staff see them only when they may see shop data.
 */
export function RoutesPage() {
  const data = useTeamData();
  const { role, company } = useReadySession();
  const [params, setParams] = useSearchParams();
  const showVisits = customerAccess(role, company.mode, company.companySeesShopData).viewList;

  if (data.scope === null) {
    return <EmptyState title={t('team.noScope.title')} description={t('team.noScope.body')} />;
  }

  const plan: TabItem = {
    value: 'plan',
    label: t('routes.tab.plan'),
    content: <RoutesTab data={data} />,
  };
  const items: TabItem[] = showVisits
    ? [{ value: 'visits', label: t('routes.tab.visits'), content: <VisitsTab data={data} /> }, plan]
    : [plan];
  const tab = showVisits && params.get('tab') !== 'plan' ? 'visits' : 'plan';

  return (
    <>
      <PageHeader title={t('nav.routes')} description={t('routes.description')} />
      <Tabs
        items={items}
        value={tab}
        onChange={(value) => setParams(value === 'visits' ? {} : { tab: value }, { replace: true })}
        aria-label={t('routes.tabs.label')}
      />
    </>
  );
}
