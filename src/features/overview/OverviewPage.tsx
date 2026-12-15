import { lazy, Suspense } from 'react';
import { useReadySession } from '../../app/session-context';
import { t } from '../../lib/i18n';
import { PageHeader, Skeleton } from '../../ui';
import { BusinessOverview } from './BusinessOverview';
import { StoreOverview } from './StoreOverview';

// A separate chunk: only a distributor in a principal-mode company opens it.
const DistributorOverview = lazy(() =>
  import('./DistributorOverview').then((m) => ({ default: m.DistributorOverview })),
);

/**
 * The home page. Owners and managers see everything; a distributor in a company
 * with distributors sees its own working-day board; in direct mode (one
 * distributor, no orders or company bills) it sees the business overview; the
 * store sees stock, orders to set and GRNs.
 */
export function OverviewPage() {
  const { role, company } = useReadySession();
  return (
    <>
      <PageHeader title={t('nav.overview')} />
      {role === 'store' ? (
        <StoreOverview />
      ) : role === 'distributor' && company.mode === 'principal' ? (
        <Suspense
          fallback={
            <div role="status" aria-busy="true" className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <span className="sr-only">{t('common.loading')}</span>
              {[0, 1, 2].map((index) => (
                <Skeleton key={index} className="h-40 w-full" />
              ))}
            </div>
          }
        >
          <DistributorOverview />
        </Suspense>
      ) : (
        <BusinessOverview />
      )}
    </>
  );
}
