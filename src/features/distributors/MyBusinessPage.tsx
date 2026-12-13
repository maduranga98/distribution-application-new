import { useReadySession } from '../../app/session-context';
import { t } from '../../lib/i18n';
import { EmptyState } from '../../ui';
import { DistributorProfile } from './DistributorProfile';

/** /my-business: a distributor's own profile. The id is the claim, never a URL parameter. */
export function MyBusinessPage() {
  const session = useReadySession();
  if (!session.distributorId) {
    return (
      <EmptyState
        title={t('distributors.myBusiness.noneTitle')}
        description={t('distributors.myBusiness.noneBody')}
      />
    );
  }
  return <DistributorProfile distributorId={session.distributorId} audience="self" />;
}
