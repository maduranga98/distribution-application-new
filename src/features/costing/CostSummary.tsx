import type { CostBreakdown } from '../../lib/costing';
import { marginBp } from '../../lib/costing';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { formatBasisPoints } from '../../lib/pricing';
import { Card } from '../../ui';

type Props = {
  breakdown: CostBreakdown;
  /** Today's selling price of the product, in cents. */
  currentPrice: number;
};

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="text-sm text-neutral-500">{label}</dt>
      <dd
        className={`whitespace-nowrap text-right tabular-nums text-neutral-900 ${strong ? 'text-lg font-semibold' : 'text-sm'}`}
      >
        {value}
      </dd>
    </div>
  );
}

export function CostSummary({ breakdown, currentPrice }: Props) {
  const margin = marginBp(currentPrice, breakdown.unit);
  const suggestedMargin = marginBp(breakdown.suggestedPrice, breakdown.unit);
  return (
    <Card title={t('costing.summary.title')}>
      <dl className="divide-y divide-neutral-100">
        <Row label={t('costing.summary.materials')} value={formatLkr(breakdown.materials)} />
        <Row label={t('costing.summary.wastage')} value={formatLkr(breakdown.wastage)} />
        <Row label={t('costing.kind.packing')} value={formatLkr(breakdown.extras.packing)} />
        <Row label={t('costing.kind.labour')} value={formatLkr(breakdown.extras.labour)} />
        <Row label={t('costing.kind.other')} value={formatLkr(breakdown.extras.other)} />
        <Row label={t('costing.summary.unit')} value={formatLkr(breakdown.unit)} strong />
        <Row
          label={t('costing.summary.suggested')}
          value={formatLkr(breakdown.suggestedPrice)}
          strong
        />
        <Row
          label={t('costing.summary.suggestedMargin')}
          value={suggestedMargin === null ? '—' : `${formatBasisPoints(suggestedMargin)}%`}
        />
        <Row label={t('costing.summary.current')} value={formatLkr(currentPrice)} />
        <Row
          label={t('costing.summary.currentMargin')}
          value={margin === null ? '—' : `${formatBasisPoints(margin)}%`}
        />
      </dl>
      {margin !== null && margin < 0 && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {t('costing.summary.loss')}
        </p>
      )}
      <p className="mt-3 text-sm text-neutral-500">{t('costing.summary.vat')}</p>
    </Card>
  );
}
