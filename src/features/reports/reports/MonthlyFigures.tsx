import { t } from '../../../lib/i18n';
import {
  FIGURE_KEYS,
  type FigureKey,
  type MonthComparison,
  type MonthFigures,
} from '../../../lib/monthlySales';
import { Card, StatCard } from '../../../ui';
import { FIGURE_LABELS, formatChange, formatFigure } from './monthlyFormat';

function changeTone(key: FigureKey, bp: number | null): string {
  if (bp === null || bp === 0) return 'text-neutral-500';
  // More returns is worse; everything else more is better.
  const good = key === 'salesReturns' || key === 'marketReturns' ? bp < 0 : bp > 0;
  return good ? 'text-green-700' : 'text-red-700';
}

type Props = { figures: MonthFigures; comparison: MonthComparison; previousLabel: string; lastYearLabel: string };

/** The seven headline figures as cards, and the comparison table below them. */
export function MonthlyFigures({ figures, comparison, previousLabel, lastYearLabel }: Props) {
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {FIGURE_KEYS.map((key) => (
          <StatCard
            key={key}
            label={FIGURE_LABELS[key]()}
            value={formatFigure(key, figures[key])}
            hint={t('reports.monthly.vsPrevious', {
              change: formatChange(comparison[key].month.changeBp),
              month: previousLabel,
            })}
          />
        ))}
      </div>
      <Card title={t('reports.monthly.comparison')} flush>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr className="border-b border-neutral-100 text-xs font-medium text-neutral-500">
                <th scope="col" className="px-4 py-3 text-left">
                  {t('reports.monthly.figure')}
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  {t('reports.monthly.thisMonth')}
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  {previousLabel}
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  {t('reports.monthly.change')}
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  {lastYearLabel}
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  {t('reports.monthly.change')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 tabular-nums">
              {FIGURE_KEYS.map((key) => {
                const row = comparison[key];
                return (
                  <tr key={key}>
                    <th scope="row" className="px-4 py-2.5 text-left font-medium text-neutral-900">
                      {FIGURE_LABELS[key]()}
                    </th>
                    <td className="px-4 py-2.5 text-right">{formatFigure(key, figures[key])}</td>
                    <td className="px-4 py-2.5 text-right text-neutral-600">
                      {formatFigure(key, row.month.previous)}
                    </td>
                    <td className={`px-4 py-2.5 text-right ${changeTone(key, row.month.changeBp)}`}>
                      {formatChange(row.month.changeBp)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-neutral-600">
                      {formatFigure(key, row.lastYear.previous)}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right ${changeTone(key, row.lastYear.changeBp)}`}
                    >
                      {formatChange(row.lastYear.changeBp)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
