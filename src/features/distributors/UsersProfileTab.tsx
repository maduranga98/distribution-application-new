import { useState } from 'react';
import { useCan } from '../../app/useCan';
import { CreateLoginModal } from './CreateLoginModal';
import type { ProfileTabProps } from './profileTabs';
import { UsersTab } from './UsersTab';

/**
 * The Users tab of the profile. Staff with user.create can make a login for the
 * distributor; the distributor itself only sees its logins (distributor logins
 * are made by the company, reps in Team).
 */
export function UsersProfileTab({ distributorId, audience, distributor }: ProfileTabProps) {
  const mayCreate = useCan('user.create');
  const [creating, setCreating] = useState(false);
  const staff = audience === 'staff';

  return (
    <>
      <UsersTab
        distributorId={distributorId}
        // The "reactivate to create a login" hint is for staff only.
        canCreate={staff ? distributor.active : true}
        allowed={staff && mayCreate}
        onCreate={() => setCreating(true)}
      />
      {staff && (
        <CreateLoginModal
          open={creating}
          onClose={() => setCreating(false)}
          distributor={distributor}
        />
      )}
    </>
  );
}
