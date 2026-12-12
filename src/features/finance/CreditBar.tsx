import { creditTone, type CreditTone } from '../../lib/balances';
import { t } from '../../lib/i18n';

const FILL: Record<CreditTone, string> = {
  ok: 'bg-accent-600',
  warn: 'bg-amber-500',
  over: 'bg-red-600',
};

/** How much of the credit limit is used: a thin bar and a whole percent. No limit shows a dash. */
export function CreditBar({ percent }: { percent: number | null }) {
  if (percent === null) return <span className="text-neutral-400">—</span>;
  const tone = creditTone(percent);
  return (
    <div className="flex min-w-28 items-center gap-2">
      <div
        role="progressbar"
        aria-label={t('balances.col.usage')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(percent, 100)}
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-neutral-100"
      >
        <div className={`h-full ${FILL[tone]}`} style={{ width: `${Math.min(percent, 100)}%` }} />
      </div>
      <span className={`w-10 text-right text-xs tabular-nums ${tone === 'over' ? 'font-medium text-red-700' : 'text-neutral-600'}`}>
        {percent}%
      </span>
    </div>
  );
}
