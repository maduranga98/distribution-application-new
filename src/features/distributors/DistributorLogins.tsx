import { UsersTab } from '../team/UsersTab';
import { useTeamData } from '../team/useTeamData';

const DISTRIBUTOR_ROLES = ['distributor'] as const;

/** Every distributor's logins, with password reset and deactivation. */
export function DistributorLogins() {
  const data = useTeamData();
  return <UsersTab data={data} roles={DISTRIBUTOR_ROLES} />;
}
