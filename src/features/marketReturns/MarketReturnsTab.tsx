import { useMemo } from 'react';
import { useReadySession } from '../../app/session-context';
import { useMarketClaims, useMarketReturns } from '../../data/useMarketReturns';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { REASON_KEYS, monthlyByReason, openClaims, totalStuck } from '../../lib/marketReturns';
import { scopeFor } from '../../lib/scope';
import { Card, StatCard } from '../../ui';
import { ClaimsTable } from './ClaimsTable';
import { MarketReturnsTable } from './MarketReturnsTable';
import { useReturnNames } from './useReturnNames';

const HEAD = 'px-5 py-2 text-left text-xs font-medium uppercase tracking-wide text-neutral-500';

/**
 * A distributor's market returns for a tab of its profile: stock stuck in the
 * returns area, open claims, this month's returns by reason, the returns and the
 * claims. Takes only the distributor id so one registry line adds it. A
 * distributor sees its own whatever id is passed (the query uses its claim).
 */
export function MarketReturnsTab({ distributorId }: { distributorId: string }) {
  const session = useReadySession();
  const scope = useMemo(
    () =>
      session.role === 'distributor'
        ? scopeFor(session.role, session.distributorId)
        : ({ kind: 'distributor', distributorId } as const),
    [session.role, session.distributorId, distributorId],
  );
  const returns = useMarketReturns(session.companyId, scope);
  const claims = useMarketClaims(session.companyId, scope);
  const rows = useMemo(() => (returns.status === 'ready' ? returns.rows : []), [returns]);
  const names = useReturnNames(
    scope,
    useMemo(() => rows.map((row) => row.customerId), [rows]),
  );
  const open = useMemo(() => openClaims(claims.status === 'ready' ? claims.rows : []), [claims]);
  const month = todayColombo().slice(0, 7);
  const byReason = useMemo(() => monthlyByReason(rows, month), [rows, month]);
  const loading = returns.status === 'loading' || names.loading;

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard
          label={t('marketReturns.stat.stuck')}
          value={formatLkr(totalStuck(rows))}
          hint={t('marketReturns.stat.stuckHint')}
          loading={loading}
        />
        <StatCard
          label={t('marketReturns.stat.openClaims')}
          value={open.length}
          hint={t('marketReturns.stat.openClaimsHint', {
            value: formatLkr(open.reduce((sum, claim) => sum + claim.totalValue, 0)),
          })}
          loading={claims.status === 'loading'}
        />
      </div>

      <Card title={t('marketReturns.profile.month')} flush>
        {byReason.length === 0 ? (
          <p className="px-5 py-4 text-sm text-neutral-500">
            {t('marketReturns.profile.monthEmpty')}
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-neutral-100">
              <tr>
                <th className={HEAD}>{t('marketReturns.profile.col.reason')}</th>
                <th className={`${HEAD} text-right`}>{t('marketReturns.profile.col.qty')}</th>
                <th className={`${HEAD} text-right`}>{t('marketReturns.profile.col.value')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {byReason.map((entry) => (
                <tr key={entry.reason}>
                  <td className="px-5 py-2.5">{t(REASON_KEYS[entry.reason])}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{entry.qty}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{formatLkr(entry.atCost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card flush title={t('marketReturns.profile.recent')}>
        <MarketReturnsTable
          rows={rows}
          status={null}
          names={names}
          loading={loading}
          error={returns.status === 'error' ? returns.message : undefined}
        />
      </Card>
      <Card flush title={t('marketReturns.profile.claims')}>
        <ClaimsTable
          rows={claims.status === 'ready' ? claims.rows : []}
          loading={claims.status === 'loading'}
          error={claims.status === 'error' ? claims.message : undefined}
        />
      </Card>
    </div>
  );
}
