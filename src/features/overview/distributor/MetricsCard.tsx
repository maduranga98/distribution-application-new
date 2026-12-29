import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Loaded } from '../../../data/useLoad';
import { t } from '../../../lib/i18n';
import { AsyncCard } from '../AsyncCard';

export type Metric = { label: string; value: ReactNode; hint?: string; warn?: boolean };

type MetricsCardProps<T> = {
  title: string;
  /** The module this card links to. */
  to: string;
  linkLabel?: string;
  state: Loaded<T>;
  onRetry?: () => void;
  metrics: (value: T) => Metric[];
  /** Text shown instead of the figures when `metrics` returns none. */
  empty?: string;
  /** Extra content under the figures, such as a progress bar. */
  footer?: (value: T) => ReactNode;
  className?: string;
};

/** A home-page card of two or three figures with a link to its module. */
export function MetricsCard<T>({
  title,
  to,
  linkLabel,
  state,
  onRetry,
  metrics,
  empty,
  footer,
  className = '',
}: MetricsCardProps<T>) {
  return (
    <AsyncCard
      title={title}
      state={state}
      onRetry={onRetry}
      lines={2}
      className={className}
      actions={
        <Link to={to} className="text-sm font-medium text-accent-700 hover:underline">
          {linkLabel ?? t('overview.viewAll')}
        </Link>
      }
    >
      {(value) => {
        const items = metrics(value);
        if (items.length === 0 && empty) {
          return <p className="py-4 text-center text-sm text-neutral-500">{empty}</p>;
        }
        return (
          <>
            <dl className="flex flex-wrap gap-x-10 gap-y-4">
              {items.map((item) => (
                <div key={item.label}>
                  <dt className="text-sm text-neutral-500">{item.label}</dt>
                  <dd
                    className={`mt-1 whitespace-nowrap text-xl font-semibold tabular-nums tracking-tight ${
                      item.warn ? 'text-amber-700' : ''
                    }`}
                  >
                    {item.value}
                  </dd>
                  {item.hint && <p className="mt-0.5 text-xs text-neutral-500">{item.hint}</p>}
                </div>
              ))}
            </dl>
            {footer?.(value)}
          </>
        );
      }}
    </AsyncCard>
  );
}
