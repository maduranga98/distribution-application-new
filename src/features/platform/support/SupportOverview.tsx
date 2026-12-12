import { t } from '../../../lib/i18n';
import { cellText } from '../../../lib/platform';
import { isRecord } from '../../../lib/readers';
import type { SupportCompany } from '../../../data/platformApi';
import { Card } from '../../../ui';

function Pairs({ values }: { values: Record<string, unknown> }) {
  const entries = Object.entries(values).sort(([a], [b]) => a.localeCompare(b));
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
      {entries.map(([key, value]) => (
        <div key={key} className="min-w-0">
          <dt className="text-xs text-neutral-500">{key}</dt>
          <dd className="mt-0.5 break-words text-sm text-neutral-900">
            {isRecord(value) || Array.isArray(value)
              ? JSON.stringify(value)
              : cellText(value) || '–'}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The company's profile, its settings and its counts, read-only. */
export function SupportOverview({ company }: { company: SupportCompany }) {
  const { settings, ...profile } = company.data;
  return (
    <div className="flex flex-col gap-4">
      <Card title={t('platform.support.profile')}>
        <Pairs values={{ id: company.id, ...profile }} />
      </Card>
      {isRecord(settings) && (
        <Card title={t('platform.support.settings')}>
          <Pairs values={settings} />
        </Card>
      )}
      {company.stats && (
        <Card title={t('platform.detail.counts')}>
          <Pairs
            values={{
              distributors: company.stats.distributors,
              reps: company.stats.reps,
              invoices: company.stats.invoices,
            }}
          />
        </Card>
      )}
    </div>
  );
}
