import { Link } from 'react-router-dom';
import type { LowStockRow } from '../../data/useOverview';
import { LOW_STOCK_LIMIT } from '../../data/useOverview';
import type { Loaded } from '../../data/useLoad';
import { t } from '../../lib/i18n';
import { Badge } from '../../ui';
import { AsyncCard } from './AsyncCard';

type LowStockCardProps = {
  rows: Loaded<LowStockRow[]>;
  threshold: number;
  onRetry: () => void;
  className?: string;
};

/** Stock at or below the low-stock threshold in Settings, emptiest first. */
export function LowStockCard({ rows, threshold, onRetry, className = '' }: LowStockCardProps) {
  return (
    <AsyncCard
      title={t('overview.lowStock')}
      state={rows}
      onRetry={onRetry}
      className={className}
      actions={
        <Link to="/stock" className="text-sm font-medium text-accent-700 hover:underline">
          {t('overview.viewStock')}
        </Link>
      }
    >
      {(value) =>
        value.length === 0 ? (
          <p className="py-4 text-center text-sm text-neutral-500">
            {t('overview.lowStockNone', { threshold })}
          </p>
        ) : (
          <>
            <p className="mb-3 text-xs text-neutral-500">
              {value.length >= LOW_STOCK_LIMIT
                ? t('overview.lowStockCapped', { count: LOW_STOCK_LIMIT, threshold })
                : t('overview.lowStockHint', { threshold })}
            </p>
            <ul className="divide-y divide-neutral-100">
              {value.slice(0, 8).map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate text-neutral-900">{row.productName}</span>
                    <span className="block truncate text-xs text-neutral-500">
                      {row.locationName}
                    </span>
                  </span>
                  <Badge tone={row.qty <= 0 ? 'danger' : 'warning'}>{row.qty}</Badge>
                </li>
              ))}
            </ul>
            {value.length > 8 && (
              <p className="mt-2 text-xs text-neutral-500">
                {t('overview.andMore', { count: value.length - 8 })}
              </p>
            )}
          </>
        )
      }
    </AsyncCard>
  );
}
