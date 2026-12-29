import { t } from '../../lib/i18n';
import { PageHeader } from '../../ui';
import { UsersTab } from './UsersTab';
import { useTeamData } from './useTeamData';

const REP_ROLES = ['rep'] as const;

/** The company's own page for setting up sales reps. */
export function RepsPage() {
  const data = useTeamData();
  return (
    <>
      <PageHeader title={t('nav.salesReps')} description={t('reps.description')} />
      <UsersTab data={data} roles={REP_ROLES} />
    </>
  );
}
