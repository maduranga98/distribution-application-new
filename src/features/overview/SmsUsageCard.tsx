import { Link } from 'react-router-dom';
import type { Loaded } from '../../data/useLoad';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import type { OverviewSummary } from '../../lib/overview';
import { counter } from '../../lib/stats';
import { AsyncCard } from './AsyncCard';

/** Messages, parts, cost and failures this month, from the day totals. */
export function SmsUsageCard({ summary }: { summary: Loaded<OverviewSummary> }) {
  return (
    <AsyncCard
      title={t('overview.sms')}
      state={summary}
      lines={2}
      actions={
        <Link to="/sms" className="text-sm font-medium text-accent-700 hover:underline">
          {t('overview.viewSms')}
        </Link>
      }
    >
      {(value) => {
        const month = value.month;
        const parts: [string, string][] = [
          [t('overview.sms.messages'), String(counter(month, 'smsMessages'))],
          [t('overview.sms.parts'), String(counter(month, 'smsParts'))],
          [t('overview.sms.cost'), formatLkr(counter(month, 'smsCost'))],
          [t('overview.sms.failed'), String(counter(month, 'smsFailed'))],
        ];
        return (
          <dl className="grid grid-cols-2 gap-4">
            {parts.map(([label, text]) => (
              <div key={label}>
                <dt className="text-sm text-neutral-500">{label}</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums tracking-tight">{text}</dd>
              </div>
            ))}
          </dl>
        );
      }}
    </AsyncCard>
  );
}
