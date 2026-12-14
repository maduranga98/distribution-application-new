import { Fragment } from 'react';
import { useDayClose } from '../../data/useCashbook';
import { CASH_KIND_KEYS, dayFigures, type CashEntry } from '../../lib/cashbook';
import { formatDateTime } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { Card, EmptyState, StatCard } from '../../ui';

const HEAD = 'px-5 py-2 text-left text-xs font-medium uppercase tracking-wide text-neutral-500';
const NUM = 'px-5 py-2.5 text-right tabular-nums';

type Props = {
  companyId: string;
  distributorId: string;
  date: string;
  /** Cash in the book before this day. */
  opening: number;
  /** The day's entries. */
  entries: readonly CashEntry[];
  loading: boolean;
};

/** One day: opening cash, entries grouped by kind with the running total, closing cash and the recorded count. */
export function DayView({ companyId, distributorId, date, opening, entries, loading }: Props) {
  const figures = dayFigures(opening, entries);
  const close = useDayClose(companyId, distributorId, date);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label={t('cashbook.opening')}
          value={formatLkr(figures.opening)}
          loading={loading}
        />
        <StatCard label={t('cashbook.in')} value={formatLkr(figures.cashIn)} loading={loading} />
        <StatCard label={t('cashbook.out')} value={formatLkr(figures.cashOut)} loading={loading} />
        <StatCard
          label={t('cashbook.closing')}
          value={formatLkr(figures.closing)}
          hint={
            close.status === 'ready'
              ? t('cashbook.counted', {
                  counted: formatLkr(close.value.counted),
                  difference: formatLkr(close.value.difference),
                })
              : undefined
          }
          loading={loading}
        />
      </div>

      <Card flush title={t('cashbook.entries')}>
        {figures.groups.length === 0 ? (
          <EmptyState
            title={t('cashbook.empty.title')}
            description={t('cashbook.empty.body')}
            className="py-10"
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-neutral-100">
                <tr>
                  <th className={HEAD}>{t('cashbook.col.time')}</th>
                  <th className={HEAD}>{t('cashbook.col.note')}</th>
                  <th className={`${HEAD} text-right`}>{t('cashbook.col.amount')}</th>
                  <th className={`${HEAD} text-right`}>{t('cashbook.col.running')}</th>
                </tr>
              </thead>
              <tbody>
                {figures.groups.map((group) => (
                  <Fragment key={group.kind}>
                    <tr className="bg-neutral-50">
                      <th scope="colgroup" colSpan={2} className="px-5 py-2 text-left font-medium">
                        {t(CASH_KIND_KEYS[group.kind])}
                      </th>
                      <td className={`${NUM} font-medium`}>{formatLkr(group.total)}</td>
                      <td />
                    </tr>
                    {group.entries.map((entry) => (
                      <tr key={entry.id} className="border-t border-neutral-100">
                        <td className="px-5 py-2.5 text-neutral-500">
                          {entry.createdAt ? formatDateTime(entry.createdAt).split(',').pop() : '—'}
                        </td>
                        <td className="px-5 py-2.5 text-neutral-900">
                          {entry.note || entry.refId}
                        </td>
                        <td
                          className={`${NUM} ${entry.amount < 0 ? 'text-red-700' : 'text-neutral-900'}`}
                        >
                          {formatLkr(entry.amount)}
                        </td>
                        <td className={`${NUM} text-neutral-600`}>{formatLkr(entry.running)}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-xs text-neutral-500">{t('cashbook.chequeNote')}</p>
    </div>
  );
}
