import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useReadySession } from '../../../app/session-context';
import { useDistributor } from '../../../data/useDistributors';
import type { Loaded } from '../../../data/useLoad';
import { creditUsagePercent } from '../../../lib/balances';
import type { Distributor } from '../../../lib/distributors';
import { t } from '../../../lib/i18n';
import { formatLkr } from '../../../lib/money';
import { CreditBar } from '../../finance/CreditBar';
import { MetricsCard } from './MetricsCard';

/** What the distributor owes the company and how much of its credit is left. */
export function AccountCard({ className }: { className?: string }) {
  const { companyId, distributorId } = useReadySession();
  const own = useDistributor(companyId, distributorId);
  const state = useMemo<Loaded<Distributor>>(() => {
    if (own.status === 'ready') return { status: 'ready', value: own.distributor };
    if (own.status === 'missing') return { status: 'error', message: '' };
    return own;
  }, [own]);

  return (
    <MetricsCard
      title={t('home.account')}
      to="/my-business"
      linkLabel={t('nav.myBusiness')}
      className={className}
      state={state}
      metrics={({ balance, creditLimit }) => [
        { label: t('home.owed'), value: formatLkr(balance) },
        ...(creditLimit > 0
          ? [
              { label: t('distributors.overview.creditLimit'), value: formatLkr(creditLimit) },
              {
                label: t('distributors.overview.available'),
                value: formatLkr(Math.max(0, creditLimit - balance)),
                warn: balance > creditLimit,
              },
            ]
          : []),
      ]}
      footer={({ balance, creditLimit }) => (
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
          {creditLimit > 0 && (
            <div className="min-w-48 flex-1">
              <CreditBar percent={creditUsagePercent(balance, creditLimit)} />
            </div>
          )}
          <Link to="/bills" className="text-sm font-medium text-accent-700 hover:underline">
            {t('overview.viewBills')}
          </Link>
        </div>
      )}
    />
  );
}
