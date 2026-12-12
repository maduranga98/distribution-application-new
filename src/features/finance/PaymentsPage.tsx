import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link, useNavigate } from 'react-router-dom';
import { usePayments } from '../../data/usePayments';
import { formatDate, todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import {
  METHOD_KEYS,
  NO_PAYMENT_FILTERS,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  STATUS_KEYS,
  filterPayments,
  hasPaymentFilters,
  paymentDate,
  paymentsCsv,
  referenceOf,
  summarizePayments,
  type Payment,
  type PaymentFilters,
} from '../../lib/payments';
import { downloadCsv } from '../../lib/csv';
import { Button, Card, DataTable, DateRange, EmptyState, PageHeader, Select, StatCard } from '../../ui';
import { PaymentStatusBadge } from './PaymentStatusBadge';
import { useFinanceAccess } from './financeAccess';
import { usePartyNames } from './usePartyNames';

const linkButton =
  'inline-flex h-10 items-center rounded-lg bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700';
const secondaryLink =
  'inline-flex h-10 items-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-900 hover:bg-neutral-50';

export function PaymentsPage() {
  const access = useFinanceAccess();
  const navigate = useNavigate();
  const payments = usePayments(access.companyId, access.scope);
  const [filters, setFilters] = useState<PaymentFilters>(NO_PAYMENT_FILTERS);

  const rows = useMemo(() => (payments.status === 'ready' ? payments.rows : []), [payments]);
  const names = usePartyNames(access.companyId, rows, !access.isDistributor);
  const visible = useMemo(() => filterPayments(rows, filters), [rows, filters]);
  const summary = useMemo(() => summarizePayments(visible), [visible]);
  const today = todayColombo();

  const columns = useMemo<ColumnDef<Payment>[]>(
    () => [
      {
        id: 'receipt',
        header: t('payments.col.receipt'),
        accessorFn: (row) => row.receiptNo || '—',
        cell: ({ row }) => (
          <Link
            to={`/payments/${row.original.id}`}
            onClick={(event) => event.stopPropagation()}
            className="font-medium text-neutral-900 hover:underline"
          >
            {row.original.receiptNo || '—'}
          </Link>
        ),
      },
      {
        id: 'date',
        header: t('payments.col.date'),
        accessorFn: (row) => row.createdAt?.getTime() ?? 0,
        cell: ({ row }) => (paymentDate(row.original) ? formatDate(paymentDate(row.original)) : '—'),
        enableGlobalFilter: false,
        meta: { exportValue: (row) => paymentDate(row) },
      },
      {
        id: 'type',
        header: t('payments.col.type'),
        accessorFn: (row) => t(`payments.type.${row.type}`),
      },
      {
        id: 'party',
        header: t('payments.col.party'),
        accessorFn: (row) => names.nameOf(row),
      },
      {
        id: 'method',
        header: t('payments.col.method'),
        accessorFn: (row) => t(METHOD_KEYS[row.method]),
      },
      {
        id: 'reference',
        header: t('payments.col.reference'),
        accessorFn: (row) => referenceOf(row),
        cell: ({ row }) => referenceOf(row.original) || '—',
      },
      {
        id: 'amount',
        header: t('payments.col.amount'),
        accessorFn: (row) => row.amount,
        cell: ({ row }) => formatLkr(row.original.amount),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.amount) },
      },
      {
        id: 'status',
        header: t('payments.col.status'),
        accessorFn: (row) => t(STATUS_KEYS[row.status]),
        cell: ({ row }) => <PaymentStatusBadge status={row.original.status} />,
      },
    ],
    [names],
  );

  if (!access.scope) {
    return (
      <>
        <PageHeader title={t('payments.title')} />
        <Card>
          <EmptyState title={t('payments.noDistributor.title')} description={t('payments.noDistributor.body')} />
        </Card>
      </>
    );
  }

  const loading = payments.status === 'loading' || names.loading;
  const failure = payments.status === 'error' ? payments.message : undefined;
  const set = <K extends keyof PaymentFilters>(key: K, value: PaymentFilters[K]) =>
    setFilters((current) => ({ ...current, [key]: value }));
  const exportCsv = () =>
    downloadCsv(
      `payments-${today}.csv`,
      paymentsCsv(visible, (payment) => names.nameOf(payment), t),
    );

  return (
    <>
      <PageHeader
        title={t('payments.title')}
        description={t('payments.description')}
        actions={
          <>
            <Link to="/payments/cheques" className={secondaryLink}>
              {t('payments.cheques')}
            </Link>
            {access.canRecord && (
              <Link to="/payments/new" className={linkButton}>
                {t('payments.new')}
              </Link>
            )}
          </>
        }
      />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard label={t('payments.stat.count')} value={summary.count} loading={loading} />
        <StatCard label={t('payments.stat.received')} value={formatLkr(summary.received)} loading={loading} />
        <StatCard label={t('payments.stat.bounced')} value={formatLkr(summary.bounced)} loading={loading} />
      </div>
      <Card flush>
        <DataTable
          columns={columns}
          data={visible}
          loading={loading}
          error={failure}
          getRowId={(row) => row.id}
          onRowClick={(row) => navigate(`/payments/${row.id}`)}
          onExport={exportCsv}
          exportFileName="payments"
          emptyTitle={t(hasPaymentFilters(filters) ? 'payments.empty.filtered' : 'payments.empty.title')}
          emptyDescription={hasPaymentFilters(filters) ? undefined : t('payments.empty.body')}
          toolbar={
            <div className="flex flex-wrap items-center gap-2">
              {!access.isDistributor && (
                <Select
                  aria-label={t('payments.col.type')}
                  value={filters.type}
                  onChange={(event) =>
                    set('type', event.target.value === 'customer' || event.target.value === 'distributor' ? event.target.value : '')
                  }
                  placeholder={t('payments.filter.allTypes')}
                  options={[
                    { value: 'distributor', label: t('payments.type.distributor') },
                    { value: 'customer', label: t('payments.type.customer') },
                  ]}
                  className="w-40"
                />
              )}
              <Select
                aria-label={t('payments.col.method')}
                value={filters.method}
                onChange={(event) => {
                  const found = PAYMENT_METHODS.find((method) => method === event.target.value);
                  set('method', found ?? '');
                }}
                placeholder={t('payments.filter.allMethods')}
                options={PAYMENT_METHODS.map((method) => ({ value: method, label: t(METHOD_KEYS[method]) }))}
                className="w-40"
              />
              <Select
                aria-label={t('payments.col.status')}
                value={filters.status}
                onChange={(event) => {
                  const found = PAYMENT_STATUSES.find((status) => status === event.target.value);
                  set('status', found ?? '');
                }}
                placeholder={t('payments.filter.allStatuses')}
                options={PAYMENT_STATUSES.map((status) => ({ value: status, label: t(STATUS_KEYS[status]) }))}
                className="w-40"
              />
              <DateRange
                value={{ from: filters.from, to: filters.to }}
                onChange={(range) => setFilters((current) => ({ ...current, ...range }))}
              />
              {hasPaymentFilters(filters) && (
                <Button variant="ghost" size="sm" onClick={() => setFilters(NO_PAYMENT_FILTERS)}>
                  {t('payments.filter.clear')}
                </Button>
              )}
            </div>
          }
        />
      </Card>
    </>
  );
}
