import { lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { t } from '../../lib/i18n';
import { PageHeader, Skeleton } from '../../ui';
import { BusinessOverview } from './BusinessOverview';
import { StoreOverview } from './StoreOverview';

// A separate chunk: only a distributor in a principal-mode company opens it.
const DistributorOverview = lazy(() =>
  import('./DistributorOverview').then((m) => ({ default: m.DistributorOverview })),
);

const shortcutClass = 'inline-flex h-10 items-center rounded-lg px-4 text-sm font-medium';
const secondaryShortcut = `${shortcutClass} border border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-50`;

/** The distributor's three most frequent jobs, one click from home. */
function DistributorShortcuts() {
  return (
    <>
      <Link to="/customers" className={secondaryShortcut}>
        {t('home.shops')}
      </Link>
      <Link to="/loading/new" className={secondaryShortcut}>
        {t('home.newLoading')}
      </Link>
      <Link
        to="/orders/new"
        className={`${shortcutClass} bg-accent-600 text-white hover:bg-accent-700`}
      >
        {t('home.newOrder')}
      </Link>
    </>
  );
}

/**
 * The home page. Owners and managers see everything; a distributor in a company
 * with distributors sees its own working-day board; in direct mode (one
 * distributor, no orders or company bills) it sees the business overview; the
 * store sees stock, orders to set and GRNs.
 */
export function OverviewPage() {
  const { role, company } = useReadySession();
  const distributorHome = role === 'distributor' && company.mode === 'principal';
  return (
    <>
      <PageHeader
        title={t('nav.overview')}
        actions={distributorHome ? <DistributorShortcuts /> : undefined}
      />
      {role === 'store' ? (
        <StoreOverview />
      ) : distributorHome ? (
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
