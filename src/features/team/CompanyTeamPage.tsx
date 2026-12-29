import { useSearchParams } from 'react-router-dom';
import { t } from '../../lib/i18n';
import { PageHeader, Tabs } from '../../ui';
import { AccessProfilesTab } from './AccessProfilesTab';
import { UsersTab } from './UsersTab';
import { useTeamData } from './useTeamData';

const STAFF_ROLES = ['owner', 'manager', 'store'] as const;

/** The company's internal team and the access profiles given to them. */
export function CompanyTeamPage() {
  const data = useTeamData();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'profiles' ? 'profiles' : 'people';

  return (
    <>
      <PageHeader title={t('nav.companyTeam')} description={t('companyTeam.description')} />
      <Tabs
        aria-label={t('nav.companyTeam')}
        value={tab}
        onChange={(value) => setParams(value === 'people' ? {} : { tab: value }, { replace: true })}
        items={[
          {
            value: 'people',
            label: t('companyTeam.tab.people'),
            content: <UsersTab data={data} roles={STAFF_ROLES} />,
          },
          {
            value: 'profiles',
            label: t('companyTeam.tab.profiles'),
            content: <AccessProfilesTab users={data.users} />,
          },
        ]}
      />
    </>
  );
}
