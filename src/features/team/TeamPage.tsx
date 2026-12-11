import { useSearchParams } from 'react-router-dom';
import { t } from '../../lib/i18n';
import { EmptyState, PageHeader, Tabs, type TabItem } from '../../ui';
import { BlocksTab } from './BlocksTab';
import { DevicesTab } from './DevicesTab';
import { RoutesTab } from './RoutesTab';
import { UsersTab } from './UsersTab';
import { VehiclesTab } from './VehiclesTab';
import { useTeamData } from './useTeamData';

const TAB_VALUES = ['users', 'vehicles', 'routes', 'blocks', 'devices'] as const;
type TabValue = (typeof TAB_VALUES)[number];

function isTab(value: string | null): value is TabValue {
  return value !== null && (TAB_VALUES as readonly string[]).includes(value);
}

/**
 * Users, vehicles, routes, invoice blocks and rep devices. The same page serves
 * owners and managers (everything) and distributors (only their own records).
 */
export function TeamPage() {
  const data = useTeamData();
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab: TabValue = isTab(requested) ? requested : 'users';

  if (data.scope === null) {
    return (
      <EmptyState title={t('team.noScope.title')} description={t('team.noScope.body')} />
    );
  }

  const items: TabItem[] = [
    { value: 'users', label: t('team.tab.users'), content: <UsersTab data={data} /> },
    { value: 'vehicles', label: t('team.tab.vehicles'), content: <VehiclesTab data={data} /> },
    { value: 'routes', label: t('team.tab.routes'), content: <RoutesTab data={data} /> },
    { value: 'blocks', label: t('team.tab.blocks'), content: <BlocksTab data={data} /> },
    { value: 'devices', label: t('team.tab.devices'), content: <DevicesTab data={data} /> },
  ];

  return (
    <>
      <PageHeader title={t('team.title')} description={t('team.description')} />
      <Tabs
        items={items}
        value={tab}
        onChange={(value) => setParams(value === 'users' ? {} : { tab: value }, { replace: true })}
        aria-label={t('team.tabs.label')}
      />
    </>
  );
}
