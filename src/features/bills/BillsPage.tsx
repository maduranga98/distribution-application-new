import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link, useNavigate } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useBills } from '../../data/useBills';
import { useDistributors } from '../../data/useDistributors';
import {
  BILL_STATUSES,
  BILL_STATUS_KEYS,
  NO_FILTERS,
  billBalance,
  billPaid,
  billsCsv,
  filterBills,
  hasFilters,
  isOverdue,
  summarizeBills,
  type Bill,
  type BillFilters,
} from '../../lib/bills';
import { downloadCsv } from '../../lib/csv';
import { formatDate, todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { scopeFor } from '../../lib/scope';
import {
  Button,
  Card,
  Checkbox,
  DataTable,
  DateRange,
  EmptyState,
  FormField,
  PageHeader,
  Select,
} from '../../ui';
import { BillStatusBadge } from './BillStatusBadge';

const linkButton =
  'inline-flex h-10 items-center rounded-lg bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700';

function money(cents: number): string {
  return formatLkr(cents);
}

/**
 * Bills to distributors (/bills): every bill for the company, a distributor's
 * own for a distributor. Filter by distributor, status, overdue and date,
 * with totals under the table and a CSV of what the filters show.
 */
export function BillsPage() {
  const session = useReadySession();
  const navigate = useNavigate();
  const isDistributor = session.role === 'distributor';
  const canCreate = session.role === 'owner' || session.role === 'manager';
  const scope = scopeFor(session.role, session.distributorId);
  const distributorId = scope?.kind === 'distributor' ? scope.distributorId : null;
  const bills = useBills(scope ? session.companyId : null, distributorId);
  const distributors = useDistributors(isDistributor ? null : session.companyId);
  const [filters, setFilters] = useState<BillFilters>(NO_FILTERS);
  const today = todayColombo();

  const rows = useMemo(() => (bills.status === 'ready' ? bills.rows : []), [bills]);
  const visible = useMemo(() => filterBills(rows, filters, today), [rows, filters, today]);
  const summary = useMemo(() => summarizeBills(visible), [visible]);

  const columns = useMemo<ColumnDef<Bill>[]>(() => {
    const cols: ColumnDef<Bill>[] = [
      {
        id: 'number',
        header: t('bills.col.number'),
        accessorFn: (row) => row.billNo,
        cell: ({ row }) => (
          <Link
            to={`/bills/${row.original.id}`}
            onClick={(event) => event.stopPropagation()}
            className="font-medium text-neutral-900 hover:underline"
          >
            {row.original.billNo}
          </Link>
        ),
      },
    ];
    if (!isDistributor) {
      cols.push({
        id: 'distributor',
        header: t('bills.col.distributor'),
        accessorFn: (row) => row.distributorName || row.distributorId,
      });
    }
    cols.push(
      {
        id: 'order',
        header: t('bills.col.order'),
        accessorFn: (row) => row.orderNo,
        cell: ({ row }) =>
          row.original.orderId ? (
            <Link
              to={`/orders/${row.original.orderId}`}
              onClick={(event) => event.stopPropagation()}
              className="text-accent-700 hover:underline"
            >
              {row.original.orderNo || row.original.orderId}
            </Link>
          ) : (
            '—'
          ),
      },
      {
        id: 'date',
        header: t('bills.col.date'),
        accessorFn: (row) => row.issueDate,
        cell: ({ row }) => (row.original.issueDate ? formatDate(row.original.issueDate) : '—'),
        enableGlobalFilter: false,
        meta: { exportValue: (row) => row.issueDate },
      },
      {
        id: 'due',
        header: t('bills.col.due'),
        accessorFn: (row) => row.dueDate,
        cell: ({ row }) => (row.original.dueDate ? formatDate(row.original.dueDate) : '—'),
        enableGlobalFilter: false,
        meta: { exportValue: (row) => row.dueDate },
      },
      {
        id: 'total',
        header: t('bills.col.total'),
        accessorFn: (row) => row.totals.total,
        cell: ({ row }) => money(row.original.totals.total),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.totals.total) },
      },
      {
        id: 'paid',
        header: t('bills.col.paid'),
        accessorFn: (row) => billPaid(row),
        cell: ({ row }) => money(billPaid(row.original)),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(billPaid(row)) },
      },
      {
        id: 'balance',
        header: t('bills.col.balance'),
        accessorFn: (row) => billBalance(row),
        cell: ({ row }) => money(billBalance(row.original)),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(billBalance(row)) },
      },
      {
        id: 'status',
        header: t('bills.col.status'),
        accessorFn: (row) => t(BILL_STATUS_KEYS[row.status]),
        cell: ({ row }) => (
          <BillStatusBadge
            status={row.original.status}
            overdue={isOverdue(row.original, todayColombo())}
          />
        ),
      },
    );
    return cols;
  }, [isDistributor]);

  if (!scope) {
    return (
      <>
        <PageHeader title={t('bills.title')} />
        <Card>
          <EmptyState
            title={t('orders.noDistributor.title')}
            description={t('orders.noDistributor.body')}
          />
        </Card>
      </>
    );
  }

  const loading = bills.status === 'loading';
  const failure = bills.status === 'error' ? bills.message : undefined;
  const filtered = hasFilters(filters);
  const set = (patch: Partial<BillFilters>) => setFilters((current) => ({ ...current, ...patch }));

  return (
    <>
      <PageHeader
        title={t('bills.title')}
        description={t(isDistributor ? 'bills.descriptionDistributor' : 'bills.description')}
        actions={
          canCreate ? (
            <Link to="/bills/new" className={linkButton}>
              {t('bills.new')}
            </Link>
          ) : undefined
        }
      />

      <Card className="mb-4">
        <div className="filter-bar flex flex-wrap items-end gap-x-5 gap-y-4">
          {!isDistributor && (
            <FormField label={t('bills.filter.distributor')} className="w-56">
              <Select
                value={filters.distributorId}
                onChange={(event) => set({ distributorId: event.target.value })}
                placeholder={t('bills.filter.allDistributors')}
                options={
                  distributors.status === 'ready'
                    ? distributors.distributors
                        .filter((item) => item.id !== 'self')
                        .map((item) => ({ value: item.id, label: item.name }))
                    : []
                }
              />
            </FormField>
          )}
          <FormField label={t('bills.filter.status')} className="w-44">
            <Select
              value={filters.status}
              onChange={(event) =>
                set({ status: BILL_STATUSES.find((s) => s === event.target.value) ?? '' })
              }
              placeholder={t('bills.filter.allStatuses')}
              options={BILL_STATUSES.map((status) => ({
                value: status,
                label: t(BILL_STATUS_KEYS[status]),
              }))}
            />
          </FormField>
          <DateRange
            value={{ from: filters.from, to: filters.to }}
            onChange={(range) => set({ from: range.from, to: range.to })}
          />
          <div className="flex h-10 items-center">
            <Checkbox
              label={t('bills.filter.overdue')}
              checked={filters.overdueOnly}
              onChange={(event) => set({ overdueOnly: event.target.checked })}
            />
          </div>
          {filtered && (
            <Button variant="ghost" onClick={() => setFilters(NO_FILTERS)}>
              {t('bills.filter.clear')}
            </Button>
          )}
        </div>
      </Card>

      <Card flush>
        <DataTable
          columns={columns}
          data={visible}
          loading={loading}
          error={failure}
          getRowId={(row) => row.id}
          onRowClick={(row) => navigate(`/bills/${row.id}`)}
          exportFileName="bills"
          onExport={() => downloadCsv(`bills-${today}.csv`, billsCsv(visible, today, t))}
          emptyTitle={t(filtered ? 'bills.empty.filtered' : 'bills.empty.title')}
          emptyDescription={
            filtered
              ? t('bills.empty.filteredBody')
              : t(isDistributor ? 'bills.empty.bodyDistributor' : 'bills.empty.body')
          }
        />
        {!loading && !failure && visible.length > 0 && (
          <div
            role="group"
            aria-label={t('bills.totals')}
            className="grid grid-cols-2 gap-x-6 gap-y-2 border-t border-neutral-200 bg-neutral-50 px-5 py-3 text-sm sm:grid-cols-4"
          >
            <div>
              <p className="text-neutral-500">{t('bills.totals')}</p>
              <p className="font-medium text-neutral-900">
                {t('bills.totals.count', { count: summary.count })}
                {summary.cancelled > 0 &&
                  ` · ${t('bills.totals.cancelled', { count: summary.cancelled })}`}
              </p>
            </div>
            <div className="sm:text-right">
              <p className="text-neutral-500">{t('bills.col.total')}</p>
              <p className="font-semibold tabular-nums text-neutral-900">{money(summary.total)}</p>
            </div>
            <div className="sm:text-right">
              <p className="text-neutral-500">{t('bills.col.paid')}</p>
              <p className="font-semibold tabular-nums text-neutral-900">{money(summary.paid)}</p>
            </div>
            <div className="sm:text-right">
              <p className="text-neutral-500">{t('bills.col.balance')}</p>
              <p className="font-semibold tabular-nums text-neutral-900">
                {money(summary.balance)}
              </p>
            </div>
          </div>
        )}
      </Card>
      <p className="mt-3 text-xs text-neutral-500">{t('bills.totals.hint')}</p>
    </>
  );
}
