import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import {
  useCompanyAccountList,
  useCompanyEntries,
  useDistributorMoney,
} from '../../data/useCompanyAccounts';
import { useDistributors } from '../../data/useDistributors';
import { useProducts } from '../../data/useProducts';
import { accountBalances } from '../../lib/companyAccounts';
import type { Books, DistributorParty } from '../../lib/companyReport';
import { t } from '../../lib/i18n';
import { Button, Card, EmptyState, PageHeader, Spinner, Tabs } from '../../ui';
import { CashTab } from './CashTab';
import { EntryDrawer } from './EntryDrawer';
import { ExpensesTab } from './ExpensesTab';
import { SummaryTab } from './SummaryTab';

const TABS = ['summary', 'expenses', 'cash'] as const;

/** The company's own accounts, for owners and managers. */
export function AccountsPage() {
  const { companyId, user } = useReadySession();
  const [params, setParams] = useSearchParams();
  const [recording, setRecording] = useState(false);
  const accounts = useCompanyAccountList(companyId);
  const entries = useCompanyEntries(companyId);
  const money = useDistributorMoney(companyId);
  const products = useProducts(companyId);
  const distributors = useDistributors(companyId);

  const requested = params.get('tab');
  const tab = TABS.find((value) => value === requested) ?? 'summary';

  const data = useMemo(() => {
    if (
      accounts.status !== 'ready' ||
      entries.status !== 'ready' ||
      money.state.status !== 'ready' ||
      products.status !== 'ready' ||
      distributors.status !== 'ready'
    ) {
      return null;
    }
    const books: Books = {
      bills: money.state.value.bills,
      credits: money.state.value.credits,
      receipts: money.state.value.receipts,
      entries: entries.rows,
      costs: new Map(products.rows.map((product) => [product.id, product.cost])),
    };
    const parties: DistributorParty[] = distributors.distributors.map((item) => ({
      id: item.id,
      name: item.name,
      balance: item.balance,
      creditLimit: item.creditLimit,
    }));
    return {
      books,
      parties,
      balances: accountBalances(accounts.rows, entries.rows, money.state.value.receipts),
    };
  }, [accounts, entries, money.state, products, distributors]);

  const failure = [accounts, entries, money.state, products, distributors]
    .map((state) => (state.status === 'error' ? state.message : ''))
    .find((message) => message !== '');

  const content = () => {
    if (failure) {
      return (
        <Card>
          <EmptyState title={t('accounts.loadError')} description={failure} />
        </Card>
      );
    }
    if (!data) {
      return (
        <div className="flex justify-center py-16 text-neutral-500">
          <Spinner size="lg" />
        </div>
      );
    }
    return (
      <Tabs
        aria-label={t('accounts.tabs')}
        value={tab}
        onChange={(value) => setParams({ tab: value }, { replace: true })}
        items={[
          {
            value: 'summary',
            label: t('accounts.tab.summary'),
            content: <SummaryTab {...data} />,
          },
          {
            value: 'expenses',
            label: t('accounts.tab.expenses'),
            content: (
              <ExpensesTab
                companyId={companyId}
                uid={user.uid}
                entries={data.books.entries}
                accounts={data.balances}
              />
            ),
          },
          {
            value: 'cash',
            label: t('accounts.tab.cash'),
            content: (
              <CashTab
                companyId={companyId}
                uid={user.uid}
                entries={data.books.entries}
                accounts={data.balances}
              />
            ),
          },
        ]}
      />
    );
  };

  return (
    <>
      <PageHeader
        title={t('accounts.title')}
        description={t('accounts.description')}
        actions={
          <>
            <Button variant="secondary" onClick={money.reload}>
              {t('accounts.refresh')}
            </Button>
            <Button onClick={() => setRecording(true)} disabled={!data}>
              {t('accounts.record')}
            </Button>
          </>
        }
      />
      {content()}
      {recording && data && (
        <EntryDrawer
          companyId={companyId}
          uid={user.uid}
          accounts={data.balances}
          onClose={() => setRecording(false)}
        />
      )}
    </>
  );
}
