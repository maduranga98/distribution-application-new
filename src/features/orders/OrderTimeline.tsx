import { formatDateTime } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { ORDER_STATUS_KEYS, buildTimeline, type Order, type TimelineState } from '../../lib/orders';

const DOT: Record<TimelineState, string> = {
  done: 'border-accent-600 bg-accent-600',
  current: 'border-accent-600 bg-white ring-4 ring-accent-100',
  upcoming: 'border-neutral-300 bg-white',
  closed: 'border-red-600 bg-red-600',
};

const LABEL: Record<TimelineState, string> = {
  done: 'text-neutral-900',
  current: 'font-semibold text-neutral-900',
  upcoming: 'text-neutral-400',
  closed: 'font-semibold text-red-700',
};

const STATE_KEY = {
  done: 'orders.timeline.done',
  current: 'orders.timeline.current',
  upcoming: 'orders.timeline.upcoming',
  closed: 'orders.timeline.closed',
} as const;

/** The path of an order, from placed to received, with when each step happened. */
export function OrderTimeline({ order }: { order: Pick<Order, 'status' | 'history'> }) {
  const steps = buildTimeline(order);
  return (
    <ol aria-label={t('orders.timeline.label')} className="flex flex-col">
      {steps.map((step, index) => (
        <li key={step.status} className="relative flex gap-3 pb-5 last:pb-0">
          {index < steps.length - 1 && (
            <span
              aria-hidden="true"
              className="absolute left-[7px] top-4 h-full w-px bg-neutral-200"
            />
          )}
          <span
            aria-hidden="true"
            className={`relative mt-1 h-4 w-4 shrink-0 rounded-full border-2 ${DOT[step.state]}`}
          />
          <div className="min-w-0 text-sm">
            <p className={LABEL[step.state]}>
              {t(ORDER_STATUS_KEYS[step.status])}
              <span className="sr-only"> ({t(STATE_KEY[step.state])})</span>
            </p>
            {step.at && (
              <p className="text-neutral-500">
                {formatDateTime(step.at)}
                {step.by === 'system' && ` · ${t('orders.timeline.system')}`}
              </p>
            )}
            {step.note !== '' && <p className="mt-0.5 break-words text-neutral-600">{step.note}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}
