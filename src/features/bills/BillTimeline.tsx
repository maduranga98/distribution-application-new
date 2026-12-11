import {
  buildBillTimeline,
  type Bill,
  type PaymentAllocation,
  type TimelineKind,
} from '../../lib/bills';
import { formatDate, formatDateTime, todayColombo } from '../../lib/dates';
import type { MessageKey } from '../../lib/i18n';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';

const LABELS: Record<TimelineKind, MessageKey> = {
  issued: 'bills.timeline.issued',
  payment: 'bills.timeline.payment',
  notice: 'bills.timeline.notice',
  cancelled: 'bills.timeline.cancelled',
  overdue: 'bills.timeline.overdue',
};

const DOT: Record<TimelineKind, string> = {
  issued: 'border-accent-600 bg-accent-600',
  payment: 'border-green-600 bg-green-600',
  notice: 'border-neutral-400 bg-white',
  cancelled: 'border-neutral-500 bg-neutral-500',
  overdue: 'border-red-600 bg-red-600',
};

/** What happened to a bill, oldest first: issued, notices, payments, cancellation, overdue. */
export function BillTimeline({
  bill,
  allocations,
}: {
  bill: Bill;
  allocations: readonly PaymentAllocation[];
}) {
  const entries = buildBillTimeline(bill, allocations, todayColombo());
  if (entries.length === 0) {
    return <p className="text-sm text-neutral-500">{t('bills.timeline.empty')}</p>;
  }
  return (
    <ol aria-label={t('bills.timeline.label')} className="flex flex-col">
      {entries.map((entry, index) => (
        <li key={entry.key} className="relative flex gap-3 pb-5 last:pb-0">
          {index < entries.length - 1 && (
            <span
              aria-hidden="true"
              className="absolute left-[7px] top-4 h-full w-px bg-neutral-200"
            />
          )}
          <span
            aria-hidden="true"
            className={`relative mt-1 h-4 w-4 shrink-0 rounded-full border-2 ${DOT[entry.kind]}`}
          />
          <div className="min-w-0 text-sm">
            <p className="font-medium text-neutral-900">
              {t(LABELS[entry.kind])}
              {entry.kind === 'payment' && ` · ${formatLkr(entry.amount)}`}
            </p>
            {entry.at && (
              <p className="text-neutral-500">
                {entry.kind === 'overdue' ? formatDate(entry.note) : formatDateTime(entry.at)}
              </p>
            )}
            {entry.note !== '' && entry.kind !== 'overdue' && (
              <p className="mt-0.5 break-words text-neutral-600">{entry.note}</p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
