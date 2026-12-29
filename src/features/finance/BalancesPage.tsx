import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useCan } from '../../app/useCan';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useFollowUps } from '../../data/useFollowUps';
import { useBalanceCustomers } from '../../data/useBalanceCustomers';
import { useDistributor, useDistributors } from '../../data/useDistributors';
import { useBalanceSources } from '../../data/useFinanceSources';
import { downloadCsv } from '../../lib/csv';
import { startOfMonth, todayColombo } from '../../lib/dates';
import {
  ageFacts,
  ageingByParty,
  balancesCsv,
  lastPaymentDates,
  buildBalanceRows,
  openItemOf,
  totalBalances,
  type BalanceRow,
  type PartyInfo,
  type OpenItem,
  type RowExtras,
} from '../../lib/balances';
import { applyCreditFilters, NO_FILTERS, type CreditFilters } from '../../lib/creditFilters';
import { toLocalPhone } from '../../lib/customers';
import type { ReminderShop } from '../../lib/creditReminder';
import { customersWithOpenPromise } from '../../lib/followUps';
import { SETTINGS_DEFAULTS } from '../../lib/settings';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { groupMovements } from '../../lib/statement';
import type { PartyType } from '../../lib/financeSources';
import { Button, Card, DateRange, EmptyState, PageHeader, StatCard, Tabs } from '../../ui';
import { SELF_DISTRIBUTOR_ID } from '../../data/constants';
import { BalancesTable } from './BalancesTable';
import { CreditFilterBar } from './CreditFilterBar';
import { ReminderModal } from './ReminderModal';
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
  const [filters, setFilters] = useState<CreditFilters>(NO_FILTERS);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [reminding, setReminding] = useState(false);
  const canRemind = useCan('credit.manage');
  const from = range.from || '0000-01-01';
  const to = range.to || today;

  const showDistributors = !access.direct;
  // A distributor works with its shops; its own account with the company is the second tab.
  const fallbackTab: PartyType =
    showDistributors && !access.isDistributor ? 'distributor' : 'customer';
  const requested = params.get('tab');
  const tab: PartyType =
    isTab(requested) && (requested === 'customer' || showDistributors) ? requested : fallbackTab;

  const companyId = access.scope ? access.companyId : null;
  const sources = useBalanceSources(companyId, access.scope);
  const customers = useBalanceCustomers(companyId, access.scope);
  const followUps = useFollowUps(companyId, access.scope, { openOnly: true });
  const settings = useCompanySettings(companyId);
  const allDistributors = useDistributors(
    showDistributors && !access.isDistributor ? companyId : null,
  );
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
      customerFacts: ageFacts(shopItems, today),
      customerLastPayment: lastPaymentDates(groupMovements('customer', data)),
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
    return buildBalanceRows(
      'distributor',
      parties,
      model.distributorMovements,
      model.distributorAgeing,
      from,
      to,
    ).filter(
      (row) => row.balance !== 0 || row.billed !== 0 || row.paid !== 0 || row.adjustments !== 0,
    );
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
      creditHold: customer.creditHold,
    }));
    const promised =
      followUps.status === 'ready' ? customersWithOpenPromise(followUps.rows) : new Set<string>();
    const extras = new Map<string, Partial<RowExtras>>();
    for (const customer of customers.state.value) {
      extras.set(customer.id, {
        ...model.customerFacts.get(customer.id),
        lastPaymentDate: model.customerLastPayment.get(customer.id) ?? '',
        hasOpenPromise: promised.has(customer.id),
      });
    }
    return buildBalanceRows(
      'customer',
      parties,
      model.customerMovements,
      model.customerAgeing,
      from,
      to,
      extras,
    );
  }, [model, customers, followUps, from, to]);

  const shownCustomerRows = useMemo(
    () => applyCreditFilters(customerRows, filters),
    [customerRows, filters],
  );

  const distributorNames = useMemo(() => {
    const names = new Map<string, string>();
    if (allDistributors.status === 'ready') {
      for (const item of allDistributors.distributors) names.set(item.id, item.name);
    } else if (ownDistributor.status === 'ready') {
      names.set(ownDistributor.distributor.id, ownDistributor.distributor.name);
    }
    return names;
  }, [allDistributors, ownDistributor]);

  const reminderShops = useMemo<ReminderShop[]>(() => {
    if (customers.state.status !== 'ready') return [];
    return customers.state.value
      .filter((customer) => selected.has(customer.id))
      .map((customer) => ({
        id: customer.id,
        name: customer.name,
        distributorName: distributorNames.get(customer.distributorId) ?? '',
        balance: customer.balance,
        hasNumber: customer.phones.some((phone) => /^07\d{8}$/.test(toLocalPhone(phone))),
      }));
  }, [customers, selected, distributorNames]);

  if (!access.scope) {
    return (
      <>
        <PageHeader title={t('balances.title')} />
        <Card>
          <EmptyState
            title={t('payments.noDistributor.title')}
            description={t('payments.noDistributor.body')}
          />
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
  // Only the read this user actually makes can be waited for; the other stays idle.
  const distributorState = access.isDistributor ? ownDistributor : allDistributors;
  const loading =
    sources.state.status === 'loading' ||
    customers.state.status === 'loading' ||
    (showDistributors && distributorState.status === 'loading');
  const rows = tab === 'distributor' ? distributorRows : customerRows;
  const shownRows = tab === 'distributor' ? distributorRows : shownCustomerRows;
  const totals = totalBalances(rows);
  const reload = () => {
    sources.reload();
    customers.reload();
  };
  const exportCsv = () => downloadCsv(`balances-${tab}-${today}.csv`, balancesCsv(shownRows, t));
  const smsSettings = settings.status === 'ready' ? settings.doc.settings : SETTINGS_DEFAULTS;

  const table = (partyType: PartyType) => (
    <BalancesTable
      rows={partyType === 'distributor' ? distributorRows : shownCustomerRows}
      loading={loading}
      showCredit={partyType === 'customer'}
      toolbar={
        partyType === 'customer' ? (
          <CreditFilterBar value={filters} onChange={setFilters} />
        ) : undefined
      }
      selection={
        partyType === 'customer' && canRemind
          ? { selectedIds: selected, onChange: setSelected }
          : undefined
      }
      error={failure}
      onExport={exportCsv}
      exportFileName={`balances-${partyType}`}
      emptyTitle={t(
        partyType === 'distributor' ? 'balances.empty.distributors' : 'balances.empty.customers',
      )}
      emptyDescription={t('balances.empty.body')}
    />
  );

  return (
    <>
      <PageHeader
        title={t('balances.title')}
        description={t(
          access.isDistributor ? 'balances.description.distributor' : 'balances.description',
        )}
        actions={
          <>
            {tab === 'customer' && canRemind && (
              <Button disabled={selected.size === 0} onClick={() => setReminding(true)}>
                {t('balances.remind', { count: selected.size })}
              </Button>
            )}
            <Button variant="secondary" onClick={reload} disabled={loading}>
              {t('balances.refresh')}
            </Button>
          </>
        }
      />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard
          label={t('balances.stat.outstanding')}
          value={formatLkr(totals.balance)}
          loading={loading}
        />
        <StatCard
          label={t('balances.stat.overdue')}
          value={formatLkr(totals.overdue)}
          loading={loading}
        />
        <StatCard
          label={t('balances.stat.over90')}
          value={formatLkr(totals.ageing.over90)}
          loading={loading}
        />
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
            { value: 'customer', label: t('balances.tab.customers'), content: table('customer') },
            ...(showDistributors
              ? [
                  {
                    value: 'distributor',
                    label: t(
                      access.isDistributor ? 'balances.tab.company' : 'balances.tab.distributors',
                    ),
                    content: table('distributor'),
                  },
                ]
              : []),
          ]}
        />
      </Card>
      <ReminderModal
        open={reminding}
        shops={reminderShops}
        template={smsSettings.smsCreditReminderTemplate}
        costPerPart={smsSettings.smsCostPerPart}
        smsEnabled={smsSettings.smsEnabled}
        onClose={() => setReminding(false)}
        onSent={() => setSelected(new Set())}
      />
    </>
  );
}
