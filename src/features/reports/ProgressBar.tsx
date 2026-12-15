import { barPercent } from '../../lib/targets';
import { formatBasisPoints } from '../../lib/stats';
import { t } from '../../lib/i18n';

type ProgressBarProps = {
  /** Basis points, null when there is no target. */
  bp: number | null;
  label: string;
};

/** A thin bar for progress against a target; an exceeded target fills it, the text keeps the real figure. */
export function ProgressBar({ bp, label }: ProgressBarProps) {
  if (bp === null) return <span className="text-neutral-400">{t('targets.noTarget')}</span>;
  const width = barPercent(bp);
  const done = bp >= 10_000;
  return (
    <div className="flex min-w-32 items-center gap-2">
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={width}
        className="h-1.5 w-20 overflow-hidden rounded-full bg-neutral-100"
      >
        <div
          className={`h-full rounded-full ${done ? 'bg-accent-600' : 'bg-accent-600/60'}`}
          style={{ width: `${width}%` }}
        />
      </div>
      <span className="text-xs tabular-nums text-neutral-700">{formatBasisPoints(bp)}</span>
    </div>
  );
}
