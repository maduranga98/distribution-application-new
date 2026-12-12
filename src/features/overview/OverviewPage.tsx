import { useReadySession } from '../../app/session-context';
import { t } from '../../lib/i18n';
import { PageHeader } from '../../ui';
import { BusinessOverview } from './BusinessOverview';
import { StoreOverview } from './StoreOverview';

/**
 * The home page. Owners and managers see everything; a distributor sees only
 * its own numbers; the store sees stock, orders to set and GRNs.
 */
export function OverviewPage() {
  const { role } = useReadySession();
  return (
    <>
      <PageHeader title={t('nav.overview')} />
      {role === 'store' ? <StoreOverview /> : <BusinessOverview />}
    </>
  );
}
