import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useBalanceCustomers } from '../../data/useBalanceCustomers';
import { useBalanceSources } from '../../data/useFinanceSources';
import { useFollowUps } from '../../data/useFollowUps';
import { useHeldCustomers } from '../../data/useHeldCustomers';
import { AGEING_BUCKETS, type AgeingBucket, type OpenItem } from '../../lib/ageing';
import { AGE_BUCKET_KEYS, openItemOf, type AgeBucket } from '../../lib/balances';
import { buildCreditOverview, type HeldShop } from '../../lib/creditOverview';
import type { Customer } from '../../lib/customers';
import { formatDate, todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import type { Scope } from '../../lib/scope';
import { Button, Card, EmptyState, Spinner, StatCard } from '../../ui';
import { CreditHoldDialog } from '../customers/CreditHoldDialog';
import { DueTodayList } from './DueTodayList';

/** The bucket names of lib/ageing.ts against the message keys the Balances page already has. */
const BUCKET_KEY: Record<AgeingBucket, AgeBucket> = {
  current: 'current',
  d1to30: 'd1_30',
  d31to60: 'd31_60',
  d61to90: 'd61_90',
  over90: 'over90',
};

function Spin() {
  return (
    <div className="flex justify-center py-8 text-neutral-500">
      <Spinner size="lg" />
    </div>
  );
}

/**
 * Credit overview of one distributor: open amounts by ageing bucket, the ten
 * shops furthest past due, broken promises and the hold list. Read with
 * report.read; releasing a hold needs credit.manage. Staff and the distributor
 * itself see the same figures.
 */
export function CreditTab({ distributorId }: { distributorId: string }) {
  const { companyId } = useReadySession();
  const canManage = useCan('credit.manage');
  const scope = useMemo<Scope>(() => ({ kind: 'distributor', distributorId }), [distributorId]);
  const sources = useBalanceSources(companyId, scope);
  const customers = useBalanceCustomers(companyId, scope);
  const held = useHeldCustomers(companyId, scope);
  const followUps = useFollowUps(companyId, scope);
  const [releasing, setReleasing] = useState<Customer | null>(null);
  const today = todayColombo();

  const names = useMemo(() => {
    const map = new Map<string, string>();
    if (customers.state.status === 'ready')
      for (const c of customers.state.value) map.set(c.id, c.name);
    if (held.status === 'ready') for (const c of held.rows) map.set(c.id, c.name);
    return map;
  }, [customers, held]);

  const overview = useMemo(() => {
    if (sources.state.status !== 'ready' || followUps.status !== 'ready' || held.status !== 'ready')
      return null;
    const items: OpenItem[] = [];
    for (const invoice of sources.state.value.invoices) {
      if (invoice.kind === 'bill') continue;
      const open = openItemOf(invoice);
      if (!open) continue;
      items.push({
        partyId: open.partyId,
        partyName: names.get(open.partyId) ?? open.partyId,
        dueDate: open.dueDate || open.date,
        due: open.due,
      });
    }
    const heldShops: HeldShop[] = held.rows.map((c) => ({
      id: c.id,
      name: c.name,
      balance: c.balance,
      reason: c.creditHoldReason,
      since: c.creditHoldAt,
    }));
    return buildCreditOverview({ items, today, followUps: followUps.rows, held: heldShops });
  }, [sources, followUps, held, names, today]);

  const failure =
    sources.state.status === 'error'
      ? sources.state.message
      : followUps.status === 'error'
        ? followUps.message
        : held.status === 'error'
          ? held.message
          : undefined;
  if (failure) return <EmptyState title={t('error.generic')} description={failure} />;
  if (!overview) return <Spin />;

  const heldById = new Map(held.status === 'ready' ? held.rows.map((c) => [c.id, c]) : []);

  return (
    <div className="flex flex-col gap-6">
      {sources.state.status === 'ready' && sources.state.value.truncated && (
        <p role="status" className="text-sm text-amber-700">
          {t('credit.tab.truncated')}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label={t('credit.tab.total')} value={formatLkr(overview.total)} />
        <StatCard label={t('credit.tab.overdue')} value={formatLkr(overview.overdue)} />
      </div>

      <Card title={t('credit.tab.ageing')}>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          {AGEING_BUCKETS.map((bucket) => (
            <div key={bucket}>
              <dt className="text-sm text-neutral-500">{t(AGE_BUCKET_KEYS[BUCKET_KEY[bucket]])}</dt>
              <dd
                className={`mt-0.5 text-sm font-medium tabular-nums ${
                  bucket === 'over90' && overview.buckets[bucket] > 0
                    ? 'text-red-700'
                    : 'text-neutral-900'
                }`}
              >
                {formatLkr(overview.buckets[bucket])}
              </dd>
            </div>
          ))}
        </dl>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={t('credit.tab.top')}>
          {overview.topOverdue.length === 0 ? (
            <p className="text-sm text-neutral-500">{t('credit.tab.topEmpty')}</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-neutral-500">
                <tr>
                  <th className="pb-2 font-normal">{t('credit.tab.col.shop')}</th>
                  <th className="pb-2 text-right font-normal">{t('credit.tab.col.pastDue')}</th>
                  <th className="pb-2 text-right font-normal">{t('credit.tab.col.oldest')}</th>
                </tr>
              </thead>
              <tbody>
                {overview.topOverdue.map((row) => (
                  <tr key={row.partyId} className="border-t border-neutral-100">
                    <td className="py-2">
                      <Link
                        to={`/balances/statement/customer/${row.partyId}`}
                        className="font-medium text-accent-700 hover:underline"
                      >
                        {row.partyName}
                      </Link>
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {formatLkr(row.total - row.buckets.current)}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {t('balances.days', { count: row.oldestDays })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <DueTodayList distributorId={distributorId} names={names} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={t('credit.tab.broken')}>
          {overview.broken.length === 0 ? (
            <p className="text-sm text-neutral-500">{t('credit.tab.brokenEmpty')}</p>
          ) : (
            <ul className="divide-y divide-neutral-100">
              {overview.broken.map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                  <Link
                    to={`/customers/${row.customerId}`}
                    className="font-medium text-accent-700 hover:underline"
                  >
                    {names.get(row.customerId) ?? row.customerId}
                  </Link>
                  <span className="text-neutral-600">
                    {row.promisedAmount !== null && `${formatLkr(row.promisedAmount)} · `}
                    {row.promisedDate ? formatDate(row.promisedDate) : formatDate(row.dueDate)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t('credit.tab.held')}>
          {overview.held.length === 0 ? (
            <p className="text-sm text-neutral-500">{t('credit.tab.heldEmpty')}</p>
          ) : (
            <ul className="divide-y divide-neutral-100">
              {overview.held.map((shop) => (
                <li
                  key={shop.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <Link
                      to={`/customers/${shop.id}`}
                      className="font-medium text-accent-700 hover:underline"
                    >
                      {shop.name}
                    </Link>
                    <p className="truncate text-neutral-500">
                      {shop.reason}
                      {shop.since && ` · ${formatDate(shop.since)}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="tabular-nums text-neutral-700">{formatLkr(shop.balance)}</span>
                    {canManage && (
                      <Button
                        variant="secondary"
                        onClick={() => setReleasing(heldById.get(shop.id) ?? null)}
                      >
                        {t('credit.release.open')}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div>
        <Link
          to="/balances?tab=customer"
          className="text-sm font-medium text-accent-700 hover:underline"
        >
          {t('credit.tab.openBalances')}
        </Link>
      </div>

      {releasing && (
        <CreditHoldDialog customer={releasing} open onClose={() => setReleasing(null)} />
      )}
    </div>
  );
}
