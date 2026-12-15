import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { useReadySession } from '../../app/session-context';
import { useDistributorDocs } from '../../data/useDistributorDocs';
import {
  humanizeStatus,
  parseBill,
  parseCustomer,
  parseOrder,
  parsePayment,
  type BillRow,
  type CustomerRow,
  type OrderRow,
  type PaymentRow,
} from '../../lib/distributorDocs';
import { formatDate, toColomboDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { toLocalMobile } from '../../lib/distributors';
import { Badge, DataTable } from '../../ui';
import { formatWhen } from './format';

const LATEST = 200;
const NEWEST = { max: LATEST, newestBy: 'createdAt' } as const;
const BILLS_NEWEST = { ...NEWEST, type: 'distributor_sale' } as const;
const SHOPS = { max: 500 } as const;

function dateColumn<T extends { createdAt: Date | null }>(): ColumnDef<T> {
  return {
    id: 'date',
    header: t('distributors.activity.date'),
    accessorFn: (row) => row.createdAt?.getTime() ?? 0,
    cell: ({ row }) => formatWhen(row.original.createdAt),
    meta: { exportValue: (row) => (row.createdAt ? toColomboDate(row.createdAt) : '') },
  };
}

function moneyColumn<T>(id: string, header: string, read: (row: T) => number): ColumnDef<T> {
  return {
    id,
    header,
    accessorFn: read,
    cell: ({ row }) => formatLkr(read(row.original)),
    meta: { align: 'right', exportValue: (row) => centsToDecimal(read(row)) },
  };
}

function statusColumn<T extends { status: string }>(): ColumnDef<T> {
  return {
    id: 'status',
    header: t('distributors.activity.status'),
    accessorFn: (row) => humanizeStatus(row.status),
    cell: ({ row }) =>
      row.original.status ? <Badge>{humanizeStatus(row.original.status)}</Badge> : '—',
  };
}

function LatestNote({ count }: { count: number }) {
  if (count < LATEST) return null;
  return (
    <p className="mt-2 text-sm text-neutral-500">
      {t('distributors.activity.latest', { count: LATEST })}
    </p>
  );
}

type TabProps = { distributorId: string };

function useCompanyId(): string {
  return useReadySession().companyId;
}

export function OrdersTab({ distributorId }: TabProps) {
  const companyId = useCompanyId();
  const state = useDistributorDocs(companyId, 'orders', distributorId, parseOrder, NEWEST);
  const columns = useMemo<ColumnDef<OrderRow>[]>(
    () => [
      {
        id: 'number',
        header: t('distributors.activity.number'),
        accessorFn: (row) => row.number,
        cell: ({ row }) => <span className="font-medium">{row.original.number}</span>,
      },
      dateColumn<OrderRow>(),
      statusColumn<OrderRow>(),
      moneyColumn<OrderRow>('total', t('distributors.activity.total'), (row) => row.total),
    ],
    [],
  );
  const rows = state.status === 'ready' ? state.rows : [];
  return (
    <div>
      <DataTable
        columns={columns}
        data={rows}
        loading={state.status === 'loading'}
        error={state.status === 'error' ? state.message : undefined}
        emptyTitle={t('distributors.orders.empty')}
        emptyDescription={t('distributors.orders.emptyBody')}
        exportFileName="distributor-orders"
        getRowId={(row) => row.id}
      />
      <LatestNote count={rows.length} />
    </div>
  );
}

export function BillsTab({ distributorId }: TabProps) {
  const companyId = useCompanyId();
  const state = useDistributorDocs(companyId, 'invoices', distributorId, parseBill, BILLS_NEWEST);
  const columns = useMemo<ColumnDef<BillRow>[]>(
    () => [
      {
        id: 'number',
        header: t('distributors.activity.number'),
        accessorFn: (row) => row.number,
        cell: ({ row }) => <span className="font-medium">{row.original.number}</span>,
      },
      dateColumn<BillRow>(),
      {
        id: 'due',
        header: t('distributors.activity.due'),
        accessorFn: (row) => row.dueDate,
        cell: ({ row }) => (row.original.dueDate ? formatDate(row.original.dueDate) : '—'),
      },
      statusColumn<BillRow>(),
      moneyColumn<BillRow>('total', t('distributors.activity.total'), (row) => row.total),
    ],
    [],
  );
  const rows = state.status === 'ready' ? state.rows : [];
  return (
    <div>
      <DataTable
        columns={columns}
        data={rows}
        loading={state.status === 'loading'}
        error={state.status === 'error' ? state.message : undefined}
        emptyTitle={t('distributors.bills.empty')}
        emptyDescription={t('distributors.bills.emptyBody')}
        exportFileName="distributor-bills"
        getRowId={(row) => row.id}
      />
      <LatestNote count={rows.length} />
    </div>
  );
}

export function PaymentsTab({ distributorId }: TabProps) {
  const companyId = useCompanyId();
  const state = useDistributorDocs(companyId, 'payments', distributorId, parsePayment, NEWEST);
  const columns = useMemo<ColumnDef<PaymentRow>[]>(
    () => [
      dateColumn<PaymentRow>(),
      moneyColumn<PaymentRow>('amount', t('distributors.activity.amount'), (row) => row.amount),
      {
        id: 'method',
        header: t('distributors.activity.method'),
        accessorFn: (row) => humanizeStatus(row.method),
      },
      {
        id: 'reference',
        header: t('distributors.activity.reference'),
        accessorFn: (row) => row.reference,
      },
    ],
    [],
  );
  const rows = state.status === 'ready' ? state.rows : [];
  const { company } = useReadySession();
  return (
    <div>
      {company.mode === 'principal' && (
        // The distributor's own statement (opening, bills, payments, credit notes, closing),
        // the same page and PDF code as a shop's statement with the distributor as the party.
        <div className="mb-3 flex justify-end">
          <Link
            to={`/balances/statement/distributor/${distributorId}`}
            className="text-sm font-medium text-accent-700 hover:underline"
          >
            {t('distributors.payments.statement')}
          </Link>
        </div>
      )}
      <DataTable
        columns={columns}
        data={rows}
        loading={state.status === 'loading'}
        error={state.status === 'error' ? state.message : undefined}
        emptyTitle={t('distributors.payments.empty')}
        emptyDescription={t('distributors.payments.emptyBody')}
        exportFileName="distributor-payments"
        getRowId={(row) => row.id}
      />
      <LatestNote count={rows.length} />
    </div>
  );
}

/** The distributor's shops. Read-only; the distributor manages them. */
export function CustomersTab({ distributorId }: TabProps) {
  const companyId = useCompanyId();
  const state = useDistributorDocs(companyId, 'customers', distributorId, parseCustomer, SHOPS);
  const columns = useMemo<ColumnDef<CustomerRow>[]>(
    () => [
      {
        id: 'name',
        header: t('distributors.customers.name'),
        accessorFn: (row) => row.name,
        cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
      },
      {
        id: 'phone',
        header: t('distributors.customers.phone'),
        accessorFn: (row) => toLocalMobile(row.phone),
      },
      {
        id: 'address',
        header: t('distributors.customers.address'),
        accessorFn: (row) => row.address,
      },
      moneyColumn<CustomerRow>(
        'balance',
        t('distributors.customers.balance'),
        (row) => row.balance,
      ),
    ],
    [],
  );
  const rows = useMemo(
    () =>
      state.status === 'ready' ? [...state.rows].sort((a, b) => a.name.localeCompare(b.name)) : [],
    [state],
  );
  return (
    <div>
      <p
        role="note"
        className="mb-3 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm text-neutral-700"
      >
        {t('distributors.customers.notice')}
      </p>
      <DataTable
        columns={columns}
        data={rows}
        loading={state.status === 'loading'}
        error={state.status === 'error' ? state.message : undefined}
        emptyTitle={t('distributors.customers.empty')}
        emptyDescription={t('distributors.customers.emptyBody')}
        exportFileName="distributor-shops"
        getRowId={(row) => row.id}
      />
    </div>
  );
}
