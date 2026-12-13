import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useDistributors } from '../../data/useDistributors';
import type { Distributor } from '../../lib/distributors';
import { t } from '../../lib/i18n';
import { SETTINGS_DEFAULTS } from '../../lib/settings';
import { Button } from '../../ui';
import { CreateLoginModal } from './CreateLoginModal';
import { DeactivateDialog } from './DeactivateDialog';
import { DistributorFormModal } from './DistributorFormModal';
import { DistributorProfile } from './DistributorProfile';
import { ReactivateDialog } from './ReactivateDialog';

type Dialog = 'edit' | 'login' | 'deactivate' | 'reactivate' | null;

function BackLink() {
  return (
    <Link
      to="/distributors"
      className="mb-4 inline-block text-sm text-neutral-600 hover:text-neutral-900"
    >
      ← {t('distributors.detail.back')}
    </Link>
  );
}

/** The staff-only header actions of a distributor: create login, edit, deactivate, reactivate. */
function StaffActions({ distributor }: { distributor: Distributor }) {
  const session = useReadySession();
  const canWrite = useCan('masterData.write');
  const canCreateUsers = useCan('user.create');
  const list = useDistributors(session.companyId);
  const settings = useCompanySettings(session.companyId);
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);

  const defaultTerms =
    settings.status === 'ready'
      ? settings.doc.settings.defaultPaymentTermsDays
      : SETTINGS_DEFAULTS.defaultPaymentTermsDays;

  return (
    <>
      {canCreateUsers && distributor.active && (
        <Button variant="secondary" onClick={() => setDialog('login')}>
          {t('distributors.users.create')}
        </Button>
      )}
      {canWrite && (
        <>
          <Button variant="secondary" onClick={() => setDialog('edit')}>
            {t('distributors.edit')}
          </Button>
          {distributor.active ? (
            <Button variant="secondary" onClick={() => setDialog('deactivate')}>
              {t('distributors.deactivate.action')}
            </Button>
          ) : (
            <Button onClick={() => setDialog('reactivate')}>
              {t('distributors.reactivate.action')}
            </Button>
          )}
        </>
      )}
      <DistributorFormModal
        open={dialog === 'edit'}
        onClose={close}
        distributor={distributor}
        distributors={list.status === 'ready' ? list.distributors : []}
        defaultPaymentTermsDays={defaultTerms}
      />
      <CreateLoginModal open={dialog === 'login'} onClose={close} distributor={distributor} />
      <DeactivateDialog open={dialog === 'deactivate'} onClose={close} distributor={distributor} />
      <ReactivateDialog open={dialog === 'reactivate'} onClose={close} distributor={distributor} />
    </>
  );
}

/** /distributors/:id for owner and manager: the shared profile with the staff actions. */
export function DistributorDetailPage() {
  const { id = '' } = useParams();
  return (
    <DistributorProfile
      distributorId={id}
      audience="staff"
      backLink={<BackLink />}
      renderActions={(distributor) => <StaffActions distributor={distributor} />}
    />
  );
}
