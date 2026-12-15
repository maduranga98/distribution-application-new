import { t } from '../../../lib/i18n';
import { formatLkr } from '../../../lib/money';
import type { FigureKey } from '../../../lib/monthlySales';
import { formatBasisPoints } from '../../../lib/stats';

export const FIGURE_LABELS: Record<FigureKey, () => string> = {
  sales: () => t('reports.monthly.totalSales'),
  billsCount: () => t('reports.monthly.bills'),
  averageBill: () => t('reports.monthly.averageBill'),
  collections: () => t('reports.monthly.collections'),
  salesReturns: () => t('reports.monthly.salesReturns'),
  marketReturns: () => t('reports.monthly.marketReturns'),
  netSales: () => t('reports.monthly.netSales'),
};

const COUNT_KEYS: ReadonlySet<FigureKey> = new Set<FigureKey>(['billsCount']);

export function formatFigure(key: FigureKey, value: number): string {
  return COUNT_KEYS.has(key) ? String(value) : formatLkr(value);
}

/** A signed change as text: "+12.5%", "-3.0%", or a dash when there is no base. */
export function formatChange(bp: number | null): string {
  if (bp === null) return '–';
  return `${bp > 0 ? '+' : bp < 0 ? '-' : ''}${formatBasisPoints(Math.abs(bp))}`;
}
