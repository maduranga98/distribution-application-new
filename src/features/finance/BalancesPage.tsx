import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useBalanceCustomers } from '../../data/useBalanceCustomers';
import { useDistributor, useDistributors } from '../../data/useDistributors';
import { useBalanceSources } from '../../data/useFinanceSources';
import { downloadCsv } from '../../lib/csv';
import { startOfMonth, todayColombo } from '../../lib/dates';
import {
  ageingByParty,
  balancesCsv,
  buildBalanceRows,
  openItemOf,
  totalBalances,
  type BalanceRow,
  type PartyInfo,
  type OpenItem,
} from '../../lib/balances';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { groupMovements } from '../../lib/statement';
import type { PartyType } from '../../lib/financeSources';
import { Button, Card, DateRange, EmptyState, PageHeader, StatCard, Tabs } from '../../ui';
import { SELF_DISTRIBUTOR_ID } from '../../data/constants';
import { BalancesTable } from './BalancesTable';
import { useFinanceAccess } from './financeAccess';

function isTab(value: string | null): value is PartyType {
  return value === 'distributor' || value === 'customer';
}

/**
 * Balances: what each distributor owes the company and what each shop owes its
 * distributor, with the period's movement, ageing from the invoices' due dates
 * and credit-limit use. Figures are anchored on the stored balances.
 */
export function BalancesPage() {
  const access = useFinanceAccess();
  const [params, setParams] = useSearchParams();
  const today = todayColombo();
  const [range, setRange] = useState({ from: startOfMonth(today), to: today });
  const from = range.from || '0000-01-01';
  const to = range.to || today;

  const showDistributors = !access.direct;
  const requested = params.get('tab');
  const tab: PartyType = isTab(requested) && (requested === 'customer' || showDistributors) ? requested : showDistributors ? 'distributor' : 'customer';

  const companyId = access.scope ? access.companyId : null;
  const sources = useBalanceSources(companyId, access.scope);
  const customers = useBalanceCustomers(companyId, access.scope);
  const allDistributors = useDistributors(showDistributors && !access.isDistributor ? companyId : null);
  const ownDistributor = useDistributor(
    showDistributors && access.isDistributor ? companyId : null,
    access.distributorId,
  );

  const model = useMemo(() => {
    if (sources.state.status !== 'ready') return null;
    const data = sources.state.value;
    const billItems: OpenItem[] = [];
    const shopItems: OpenItem[] = [];
    for (const invoice of data.invoices) {
      const item = openItemOf(invoice);
      if (item) (invoice.kind === 'bill' ? billItems : shopItems).push(item);
    }
    return {
      truncated: data.truncated,
      distributorMovements: groupMovements('distributor', data),
      customerMovements: groupMovements('customer', data),
      distributorAgeing: ageingByParty(billItems, today),
      customerAgeing: ageingByParty(shopItems, today),
    };
  }, [sources, today]);

  const distributorRows = useMemo<BalanceRow[]>(() => {
    if (!model) return [];
    const list =
      allDistributors.status === 'ready'
        ? allDistributors.distributors
        : ownDistributor.status === 'ready'
          ? [ownDistributor.distributor]
          : [];
    const parties: PartyInfo[] = list
      .filter((item) => item.id !== SELF_DISTRIBUTOR_ID)
      .map((item) => ({
        id: item.id,
        code: item.code,
        name: item.name,
        distributorId: item.id,
        balance: item.balance,
        creditLimit: item.creditLimit,
      }));
    return buildBalanceRows('distributor', parties, model.distributorMovements, model.distributorAgeing, from, to)
      .filter((row) => row.balance !== 0 || row.billed !== 0 || row.paid !== 0 || row.adjustments !== 0);
  }, [model, allDistributors, ownDistributor, from, to]);

  const customerRows = useMemo<BalanceRow[]>(() => {
    if (!model || customers.state.status !== 'ready') return [];
    const parties: PartyInfo[] = customers.state.value.map((customer) => ({
      id: customer.id,
      code: customer.code,
      name: customer.name,
      distributorId: customer.distributorId,
      balance: customer.balance,
      creditLimit: customer.creditLimit,
    }));
    return buildBalanceRows('customer', parties, model.customerMovements, model.customerAgeing, from, to);
  }, [model, customers, from, to]);

  if (!access.scope) {
    return (
      <>
        <PageHeader title={t('balances.title')} />
        <Card>
          <EmptyState title={t('payments.noDistributor.title')} description={t('payments.noDistributor.body')} />
        </Card>
      </>
    );
  }

  const failure =
    sources.state.status === 'error'
      ? sources.state.message
      : customers.state.status === 'error'
        ? customers.state.message
        : allDistributors.status === 'error'
          ? allDistributors.message
          : undefined;
  const loading =
    sources.state.status === 'loading' ||
    customers.state.status === 'loading' ||
    allDistributors.status === 'loading' ||
    ownDistributor.status === 'loading';
  const rows = tab === 'distributor' ? distributorRows : customerRows;
  const totals = totalBalances(rows);
  const reload = () => {
    sources.reload();
    customers.reload();
  };
  const exportCsv = () => downloadCsv(`balances-${tab}-${today}.csv`, balancesCsv(rows, t));

  const table = (partyType: PartyType) => (
    <BalancesTable
      rows={partyType === 'distributor' ? distributorRows : customerRows}
      loading={loading}
      error={failure}
      onExport={exportCsv}
      exportFileName={`balances-${partyType}`}
      emptyTitle={t(partyType === 'distributor' ? 'balances.empty.distributors' : 'balances.empty.customers')}
      emptyDescription={t('balances.empty.body')}
    />
  );

  return (
    <>
      <PageHeader
        title={t('balances.title')}
        description={t('balances.description')}
        actions={
          <Button variant="secondary" onClick={reload} disabled={loading}>
            {t('balances.refresh')}
          </Button>
        }
      />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard label={t('balances.stat.outstanding')} value={formatLkr(totals.balance)} loading={loading} />
        <StatCard label={t('balances.stat.overdue')} value={formatLkr(totals.overdue)} loading={loading} />
        <StatCard label={t('balances.stat.over90')} value={formatLkr(totals.ageing.over90)} loading={loading} />
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <DateRange value={range} onChange={setRange} />
        {model?.truncated && (
          <p role="status" className="text-sm text-amber-700">
            {t('balances.truncated')}
          </p>
        )}
      </div>
      <Card flush>
        <Tabs
          aria-label={t('balances.title')}
          value={tab}
          onChange={(value) => {
            if (!isTab(value)) return;
            const next = new URLSearchParams(params);
            next.set('tab', value);
            setParams(next, { replace: true });
          }}
          items={[
            ...(showDistributors
              ? [{ value: 'distributor', label: t('balances.tab.distributors'), content: table('distributor') }]
              : []),
            { value: 'customer', label: t('balances.tab.customers'), content: table('customer') },
          ]}
        />
      </Card>
    </>
  );
}
