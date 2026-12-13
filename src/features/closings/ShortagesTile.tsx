import { useMemo } from 'react';
import { openShortageTotals, type RepShortage } from '../../lib/closings';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { Button, StatCard } from '../../ui';

type Props = {
  rows: readonly RepShortage[] | null;
  expanded: boolean;
  onToggle: () => void;
};

/** The Shortages tile: how many are open and what they are worth, with a toggle for the list. */
export function ShortagesTile({ rows, expanded, onToggle }: Props) {
  const totals = useMemo(() => (rows ? openShortageTotals(rows) : null), [rows]);
  return (
    <div className="flex flex-wrap items-stretch gap-4">
      <div className="min-w-56">
        <StatCard
          label={t('shortages.tile.label')}
          value={totals?.count ?? 0}
          hint={totals ? t('shortages.tile.hint', { value: formatLkr(totals.value) }) : undefined}
          loading={totals === null}
        />
      </div>
      <div className="flex items-end">
        <Button variant="secondary" aria-expanded={expanded} onClick={onToggle}>
          {t(expanded ? 'shortages.tile.hide' : 'shortages.tile.show')}
        </Button>
      </div>
    </div>
  );
}
