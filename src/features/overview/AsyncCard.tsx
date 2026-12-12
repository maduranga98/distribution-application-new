import type { ReactNode } from 'react';
import type { Loaded } from '../../data/useLoad';
import { t } from '../../lib/i18n';
import { Button, Card, Skeleton } from '../../ui';

type AsyncCardProps<T> = {
  title: string;
  state: Loaded<T>;
  /** Called by the Retry button of the error state. */
  onRetry?: () => void;
  actions?: ReactNode;
  /** Number of placeholder lines while loading. */
  lines?: number;
  className?: string;
  children: (value: T) => ReactNode;
};

/** A card whose body is loading (skeleton), failed (message and retry) or ready. */
export function AsyncCard<T>({
  title,
  state,
  onRetry,
  actions,
  lines = 4,
  className = '',
  children,
}: AsyncCardProps<T>) {
  return (
    <Card title={title} actions={actions} className={className}>
      {state.status === 'loading' && (
        <div role="status" aria-busy="true" className="flex flex-col gap-3">
          <span className="sr-only">{t('common.loading')}</span>
          {Array.from({ length: lines }, (_, index) => (
            <Skeleton key={index} className="h-4 w-full" />
          ))}
        </div>
      )}
      {state.status === 'error' && (
        <div role="alert" className="flex flex-col items-start gap-3 text-sm text-neutral-600">
          <p>{t('overview.error')}</p>
          {onRetry && (
            <Button size="sm" variant="secondary" onClick={onRetry}>
              {t('overview.retry')}
            </Button>
          )}
        </div>
      )}
      {state.status === 'ready' && children(state.value)}
    </Card>
  );
}
