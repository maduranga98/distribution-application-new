import { Link, useSearchParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { usePurchaseOrders, useSuppliers } from '../../data/usePurchasing';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { isOpenOrder, supplierTotals } from '../../lib/purchasing';
import { PageHeader, StatCard, Tabs } from '../../ui';
import { OrdersTab } from './OrdersTab';
import { ReceiptsTable } from './ReceiptsTable';
import { SuppliersTab } from './SuppliersTab';
import { useSupplierBills } from './useSupplierBills';

const TABS = ['orders', 'bills', 'suppliers'] as const;

/** Buying into company stock: orders, what arrived, and what is owed. */
export function PurchasingPage() {
  const session = useReadySession();
  const canOrder = useCan('purchase.order');
  const canWrite = useCan('masterData.write');
  const orders = usePurchaseOrders(session.companyId);
  const suppliers = useSuppliers(session.companyId);
  const { bills, money, loading, error } = useSupplierBills();
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((value) => value === params.get('tab')) ?? 'orders';

  const orderList = orders.status === 'ready' ? orders.rows : [];
  const supplierList = suppliers.status === 'ready' ? suppliers.rows : [];
  const totals = [...supplierTotals(bills, todayColombo()).values()];

  return (
    <>
      <PageHeader
        title={t('purchasing.title')}
        description={t('purchasing.description')}
        actions={
          canOrder && (
            <Link
              to="/purchasing/orders/new"
              className="inline-flex h-10 items-center rounded-lg bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700"
            >
              {t('purchasing.newOrder')}
            </Link>
          )
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard
          label={t('purchasing.stat.toReceive')}
          value={orderList.filter(isOpenOrder).length}
          loading={orders.status === 'loading'}
        />
        {money && (
          <>
            <StatCard
              label={t('purchasing.stat.owed')}
              value={formatLkr(totals.reduce((sum, row) => sum + row.owed, 0))}
              loading={loading}
            />
            <StatCard
              label={t('purchasing.stat.overdue')}
              value={formatLkr(totals.reduce((sum, row) => sum + row.overdue, 0))}
              loading={loading}
            />
          </>
        )}
      </div>
      <Tabs
        aria-label={t('purchasing.tabs')}
        value={tab}
        onChange={(value) => setParams({ tab: value }, { replace: true })}
        items={[
          {
            value: 'orders',
            label: t('purchasing.tab.orders'),
            content: (
              <OrdersTab
                orders={orderList}
                loading={orders.status === 'loading'}
                error={orders.status === 'error' ? orders.message : undefined}
              />
            ),
          },
          {
            value: 'bills',
            label: t('purchasing.tab.bills'),
            content: <ReceiptsTable bills={bills} money={money} loading={loading} error={error} />,
          },
          {
            value: 'suppliers',
            label: t('purchasing.tab.suppliers'),
            content: (
              <SuppliersTab
                suppliers={supplierList}
                loading={suppliers.status === 'loading'}
                error={suppliers.status === 'error' ? suppliers.message : undefined}
                bills={money ? bills : null}
                canWrite={canWrite}
              />
            ),
          },
        ]}
      />
    </>
  );
}
