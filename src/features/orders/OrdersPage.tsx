import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useOrders } from '../../data/useOrders';
import { formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import {
  ORDER_TAB_KEYS,
  countByTab,
  defaultTab,
  filterByTab,
  isOrderTab,
  tabsFor,
  type Order,
  type OrderTab,
} from '../../lib/orders';
import { scopeFor } from '../../lib/scope';
import { Card, DataTable, EmptyState, PageHeader } from '../../ui';
import { OrderStatusBadge } from './OrderStatusBadge';

const linkButton =
  'inline-flex h-10 items-center rounded-lg bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700';

/** Orders list with a tab per status and its count. The company sees every order, a distributor its own. */
export function OrdersPage() {
  const session = useReadySession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const canCreate = useCan('order.create');
  const isDistributor = session.role === 'distributor';
  const scope = scopeFor(session.role, session.distributorId);
  const distributorId = scope?.kind === 'distributor' ? scope.distributorId : null;
  const orders = useOrders(scope ? session.companyId : null, distributorId);

  const tabs = tabsFor(session.role);
  const raw = params.get('tab');
  const fallback = defaultTab(session.role);
  const tab: OrderTab = isOrderTab(raw) && tabs.includes(raw) ? raw : fallback;
  const setTab = (next: OrderTab) => {
    const nextParams = new URLSearchParams(params);
    nextParams.set('tab', next);
    setParams(nextParams, { replace: true });
  };

  const rows = orders.status === 'ready' ? orders.rows : [];
  const counts = countByTab(rows);
  const visible = filterByTab(rows, tab);

  const columns = useMemo<ColumnDef<Order>[]>(() => {
    const cols: ColumnDef<Order>[] = [
      {
        id: 'orderNo',
        header: t('orders.col.number'),
        accessorFn: (row) => row.orderNo,
        cell: ({ row }) => (
          <Link
            to={`/orders/${row.original.id}`}
            onClick={(event) => event.stopPropagation()}
            className="font-medium text-neutral-900 hover:underline"
          >
            {row.original.orderNo}
          </Link>
        ),
      },
      {
        id: 'date',
        header: t('orders.col.date'),
        accessorFn: (row) => row.createdAt?.getTime() ?? 0,
        cell: ({ row }) => (row.original.createdAt ? formatDate(row.original.createdAt) : '—'),
        enableGlobalFilter: false,
        meta: {
          exportValue: (row) => (row.createdAt ? formatDate(row.createdAt) : ''),
        },
      },
    ];
    if (!isDistributor) {
      cols.push({
        id: 'distributor',
        header: t('orders.col.distributor'),
        accessorFn: (row) => row.distributorName || row.distributorId,
      });
    }
    cols.push(
      {
        id: 'items',
        header: t('orders.col.lines'),
        accessorFn: (row) => row.items.length,
        enableGlobalFilter: false,
        meta: { align: 'right' },
      },
      {
        id: 'value',
        header: t('orders.col.value'),
        accessorFn: (row) => row.total,
        cell: ({ row }) => formatLkr(row.original.total),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.total) },
      },
      {
        id: 'status',
        header: t('orders.col.status'),
        accessorFn: (row) => t(`orders.status.${row.status}`),
        cell: ({ row }) => <OrderStatusBadge status={row.original.status} />,
      },
    );
    return cols;
  }, [isDistributor]);

  if (!scope) {
    return (
      <>
        <PageHeader title={t('orders.title')} />
        <Card>
          <EmptyState
            title={t('orders.noDistributor.title')}
            description={t('orders.noDistributor.body')}
          />
        </Card>
      </>
    );
  }

  const loading = orders.status === 'loading';
  const failure = orders.status === 'error' ? orders.message : undefined;

  return (
    <>
      <PageHeader
        title={t('orders.title')}
        description={t(isDistributor ? 'orders.descriptionDistributor' : 'orders.description')}
        actions={
          canCreate ? (
            <Link to="/orders/new" className={linkButton}>
              {t('orders.new')}
            </Link>
          ) : undefined
        }
      />
      <Card flush>
        <DataTable
          columns={columns}
          data={visible}
          loading={loading}
          error={failure}
          getRowId={(row) => row.id}
          onRowClick={(row) => navigate(`/orders/${row.id}`)}
          exportFileName="orders"
          emptyTitle={t(tab === 'all' ? 'orders.empty.title' : 'orders.empty.filtered')}
          emptyDescription={
            tab === 'all'
              ? t(isDistributor ? 'orders.empty.bodyDistributor' : 'orders.empty.body')
              : undefined
          }
          toolbar={
            <div role="group" aria-label={t('orders.tab.label')} className="flex flex-wrap gap-1.5">
              {tabs.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={tab === value}
                  onClick={() => setTab(value)}
                  className={`h-9 rounded-lg px-3 text-sm font-medium transition-colors ${
                    tab === value
                      ? 'bg-accent-600 text-white'
                      : 'border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50'
                  }`}
                >
                  {t(ORDER_TAB_KEYS[value])}
                  {!loading && (
                    <span className="ml-1.5 tabular-nums opacity-70">{counts[value]}</span>
                  )}
                </button>
              ))}
            </div>
          }
        />
      </Card>
    </>
  );
}
