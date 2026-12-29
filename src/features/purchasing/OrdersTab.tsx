import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useNavigate } from 'react-router-dom';
import { formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import type { PurchaseOrder } from '../../lib/purchasing';
import { Badge, DataTable } from '../../ui';
import { ORDER_TONES } from './status';

type Props = { orders: readonly PurchaseOrder[]; loading: boolean; error?: string };

const COLUMNS: ColumnDef<PurchaseOrder>[] = [
  {
    id: 'order',
    header: t('purchasing.col.order'),
    accessorFn: (row) => row.poNo,
    cell: ({ row }) => <span className="font-medium text-neutral-900">{row.original.poNo}</span>,
  },
  { id: 'supplier', header: t('purchasing.col.supplier'), accessorFn: (row) => row.supplierName },
  {
    id: 'date',
    header: t('purchasing.col.date'),
    accessorFn: (row) => row.date,
    cell: ({ row }) => formatDate(row.original.date),
  },
  {
    id: 'expected',
    header: t('purchasing.col.expected'),
    accessorFn: (row) => row.expectedDate,
    cell: ({ row }) => (row.original.expectedDate ? formatDate(row.original.expectedDate) : ''),
  },
  {
    id: 'total',
    header: t('purchasing.col.total'),
    accessorFn: (row) => row.total,
    cell: ({ row }) => formatLkr(row.original.total),
    enableGlobalFilter: false,
    meta: { align: 'right', exportValue: (row) => centsToDecimal(row.total) },
  },
  {
    id: 'status',
    header: t('purchasing.col.status'),
    accessorFn: (row) => t(`purchasing.status.${row.status}`),
    cell: ({ row }) => (
      <Badge tone={ORDER_TONES[row.original.status]}>
        {t(`purchasing.status.${row.original.status}`)}
      </Badge>
    ),
  },
];

export function OrdersTab({ orders, loading, error }: Props) {
  const navigate = useNavigate();
  const columns = useMemo(() => COLUMNS, []);
  return (
    <DataTable
      columns={columns}
      data={orders}
      loading={loading}
      error={error}
      getRowId={(row) => row.id}
      onRowClick={(row) => navigate(`/purchasing/orders/${row.id}`)}
      exportFileName="purchase-orders"
      emptyTitle={t('purchasing.orders.empty')}
      emptyDescription={t('purchasing.orders.emptyBody')}
    />
  );
}
