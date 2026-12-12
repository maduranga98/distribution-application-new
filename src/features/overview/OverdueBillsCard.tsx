import { Link } from 'react-router-dom';
import type { OverdueBills } from '../../data/useOverview';
import type { Loaded } from '../../data/useLoad';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { AsyncCard } from './AsyncCard';

/** Company bills past their due date and still owing: how many and how much. */
export function OverdueBillsCard({
  overdue,
  onRetry,
}: {
  overdue: Loaded<OverdueBills>;
  onRetry: () => void;
}) {
  return (
    <AsyncCard
      title={t('overview.overdue')}
      state={overdue}
      onRetry={onRetry}
      lines={2}
      actions={
        <Link to="/bills" className="text-sm font-medium text-accent-700 hover:underline">
          {t('overview.viewBills')}
        </Link>
      }
    >
      {(value) =>
        value.count === 0 ? (
          <p className="py-4 text-center text-sm text-neutral-500">{t('overview.overdueNone')}</p>
        ) : (
          <dl className="grid grid-cols-2 gap-4">
            <div>
              <dt className="text-sm text-neutral-500">{t('overview.overdueCount')}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">
                {value.truncated ? `${value.count}+` : value.count}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-neutral-500">{t('overview.overdueValue')}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">
                {formatLkr(value.value)}
              </dd>
            </div>
            {value.truncated && (
              <p className="col-span-2 text-xs text-neutral-500">{t('overview.overdueCapped')}</p>
            )}
          </dl>
        )
      }
    </AsyncCard>
  );
}
