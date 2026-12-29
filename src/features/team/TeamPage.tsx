import { Navigate, useSearchParams } from 'react-router-dom';
import { useCan } from '../../app/useCan';
import { t } from '../../lib/i18n';
import { EmptyState, PageHeader, Tabs, type TabItem } from '../../ui';
import { BlocksTab } from './BlocksTab';
import { DevicesTab } from './DevicesTab';
import { RoutesTab } from './RoutesTab';
import { TargetsPage } from './TargetsPage';
import { UsersTab } from './UsersTab';
import { VehiclesTab } from './VehiclesTab';
import { useTeamContext } from './useTeamContext';
import { useTeamData } from './useTeamData';

const TAB_VALUES = ['users', 'vehicles', 'routes', 'blocks', 'devices', 'targets'] as const;
type TabValue = (typeof TAB_VALUES)[number];

function isTab(value: string | null): value is TabValue {
  return value !== null && (TAB_VALUES as readonly string[]).includes(value);
}

/**
 * Users, vehicles, routes, invoice blocks and rep devices. The same page serves
 * owners and managers (everything) and distributors (only their own records).
 */
export function TeamPage({ fleet = false }: { fleet?: boolean }) {
  const data = useTeamData();
  const canSetTargets = useCan('target.write');
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const { role } = useTeamContext();
  const fallback: TabValue = fleet ? 'vehicles' : 'users';
  const tab: TabValue =
    isTab(requested) &&
    (requested !== 'targets' || canSetTargets) &&
    (requested !== 'users' || !fleet)
      ? requested
      : fallback;

  // Company staff have separate pages; old links to Team lead to them.
  if (!fleet && role !== 'distributor') {
    const to = tab === 'users' || tab === 'targets' ? '/reps' : `/fleet?tab=${tab}`;
    return <Navigate to={to} replace />;
  }

  if (data.scope === null) {
    return <EmptyState title={t('team.noScope.title')} description={t('team.noScope.body')} />;
  }

  const items: TabItem[] = [
    ...(fleet
      ? []
      : [{ value: 'users', label: t('team.tab.users'), content: <UsersTab data={data} /> }]),
    { value: 'vehicles', label: t('team.tab.vehicles'), content: <VehiclesTab data={data} /> },
    { value: 'routes', label: t('team.tab.routes'), content: <RoutesTab data={data} /> },
    { value: 'blocks', label: t('team.tab.blocks'), content: <BlocksTab data={data} /> },
    { value: 'devices', label: t('team.tab.devices'), content: <DevicesTab data={data} /> },
    ...(canSetTargets
      ? [{ value: 'targets', label: t('team.tab.targets'), content: <TargetsPage /> }]
      : []),
  ];

  return (
    <>
      <PageHeader
        title={fleet ? t('nav.fleet') : t('team.title')}
        description={fleet ? t('fleet.description') : t('team.description')}
      />
      <Tabs
        items={items}
        value={tab}
        onChange={(value) => setParams(value === fallback ? {} : { tab: value }, { replace: true })}
        aria-label={t('team.tabs.label')}
      />
    </>
  );
}
