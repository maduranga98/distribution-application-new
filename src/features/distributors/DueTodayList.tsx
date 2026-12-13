import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useFollowUps } from '../../data/useFollowUps';
import { todayColombo, formatDate } from '../../lib/dates';
import { dueToday, FOLLOW_UP_TYPE_KEYS } from '../../lib/followUps';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import type { Scope } from '../../lib/scope';
import { Badge, Card, Spinner } from '../../ui';

type Props = {
  distributorId: string;
  /** Shop names by id, to show beside each follow-up. */
  names: ReadonlyMap<string, string>;
};

/** Open follow-ups due today or earlier for one distributor. Also used on the distributor overview. */
export function DueTodayList({ distributorId, names }: Props) {
  const { companyId } = useReadySession();
  const scope = useMemo<Scope>(() => ({ kind: 'distributor', distributorId }), [distributorId]);
  const rows = useFollowUps(companyId, scope, { openOnly: true });
  const today = todayColombo();
  const due = useMemo(
    () => (rows.status === 'ready' ? dueToday(rows.rows, today) : []),
    [rows, today],
  );

  return (
    <Card title={t('credit.tab.dueToday')}>
      {rows.status === 'loading' && (
        <div className="flex justify-center py-6 text-neutral-500">
          <Spinner />
        </div>
      )}
      {rows.status === 'error' && (
        <p role="alert" className="text-sm text-red-600">
          {rows.message}
        </p>
      )}
      {rows.status === 'ready' && due.length === 0 && (
        <p className="text-sm text-neutral-500">{t('credit.tab.dueTodayEmpty')}</p>
      )}
      {due.length > 0 && (
        <ul className="divide-y divide-neutral-100">
          {due.map((row) => (
            <li
              key={row.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
            >
              <div className="min-w-0">
                <Link
                  to={`/customers/${row.customerId}`}
                  className="font-medium text-accent-700 hover:underline"
                >
                  {names.get(row.customerId) ?? row.customerId}
                </Link>
                {row.note && <p className="truncate text-neutral-500">{row.note}</p>}
              </div>
              <div className="flex items-center gap-2">
                {row.promisedAmount !== null && (
                  <span className="tabular-nums text-neutral-700">
                    {formatLkr(row.promisedAmount)}
                  </span>
                )}
                <Badge tone={row.dueDate < today ? 'warning' : 'neutral'}>
                  {t(FOLLOW_UP_TYPE_KEYS[row.type])} · {formatDate(row.dueDate)}
                </Badge>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
