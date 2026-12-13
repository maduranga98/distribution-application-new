import { useMemo, type ReactNode } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useNavigate } from 'react-router-dom';
import { AGE_BUCKETS, AGE_BUCKET_KEYS, type BalanceRow } from '../../lib/balances';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { t } from '../../lib/i18n';
import { formatDate } from '../../lib/dates';
import { Badge, DataTable } from '../../ui';
import { CreditBar } from './CreditBar';

type Props = {
  rows: readonly BalanceRow[];
  loading: boolean;
  error?: string;
  onExport: () => void;
  exportFileName: string;
  emptyTitle: string;
  emptyDescription: string;
  /** Shops only: adds the credit hold, oldest unpaid invoice and last payment columns. */
  showCredit?: boolean;
  /** Filters shown beside the search box. */
  toolbar?: ReactNode;
  /** Adds a checkbox column (shops only). */
  selection?: { selectedIds: ReadonlySet<string>; onChange: (ids: Set<string>) => void };
};

const money = (
  key: keyof Pick<BalanceRow, 'opening' | 'billed' | 'paid' | 'adjustments' | 'closing'>,
) =>
  ({
    cell: ({ row }: { row: { original: BalanceRow } }) => formatLkr(row.original[key]),
    enableGlobalFilter: false,
    meta: { align: 'right' as const, exportValue: (row: BalanceRow) => centsToDecimal(row[key]) },
  }) as const;

/** The balances of one kind of party: period figures, ageing and credit usage. Rows open the statement. */
export function BalancesTable({
  rows,
  loading,
  error,
  onExport,
  exportFileName,
  emptyTitle,
  emptyDescription,
  showCredit = false,
  toolbar,
  selection,
}: Props) {
  const navigate = useNavigate();
  const columns = useMemo<ColumnDef<BalanceRow>[]>(
    () => [
      { id: 'code', header: t('balances.col.code'), accessorFn: (row) => row.code },
      { id: 'name', header: t('balances.col.name'), accessorFn: (row) => row.name },
      {
        id: 'opening',
        header: t('balances.col.opening'),
        accessorFn: (row) => row.opening,
        ...money('opening'),
      },
      {
        id: 'billed',
        header: t('balances.col.billed'),
        accessorFn: (row) => row.billed,
        ...money('billed'),
      },
      {
        id: 'paid',
        header: t('balances.col.paid'),
        accessorFn: (row) => row.paid,
        ...money('paid'),
      },
      {
        id: 'adjustments',
        header: t('balances.col.adjustments'),
        accessorFn: (row) => row.adjustments,
        ...money('adjustments'),
      },
      {
        id: 'closing',
        header: t('balances.col.closing'),
        accessorFn: (row) => row.closing,
        ...money('closing'),
      },
      ...AGE_BUCKETS.map<ColumnDef<BalanceRow>>((bucket) => ({
        id: bucket,
        header: t(AGE_BUCKET_KEYS[bucket]),
        accessorFn: (row) => row.ageing[bucket],
        cell: ({ row }) =>
          row.original.ageing[bucket] === 0 ? (
            <span className="text-neutral-300">—</span>
          ) : (
            <span className={bucket === 'over90' ? 'font-medium text-red-700' : undefined}>
              {formatLkr(row.original.ageing[bucket])}
            </span>
          ),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.ageing[bucket]) },
      })),
      {
        id: 'creditLimit',
        header: t('balances.col.creditLimit'),
        accessorFn: (row) => row.creditLimit,
        cell: ({ row }) =>
          row.original.creditLimit > 0 ? formatLkr(row.original.creditLimit) : '—',
        enableGlobalFilter: false,
        meta: {
          align: 'right',
          exportValue: (row) => (row.creditLimit > 0 ? centsToDecimal(row.creditLimit) : ''),
        },
      },
      {
        id: 'usage',
        header: t('balances.col.usage'),
        accessorFn: (row) => row.usagePercent ?? -1,
        cell: ({ row }) => <CreditBar percent={row.original.usagePercent} />,
        enableGlobalFilter: false,
        meta: { exportValue: (row) => (row.usagePercent === null ? '' : `${row.usagePercent}%`) },
      },
      ...(showCredit
        ? [
            {
              id: 'hold',
              header: t('balances.col.hold'),
              accessorFn: (row) => (row.creditHold ? 1 : 0),
              cell: ({ row }) =>
                row.original.creditHold ? (
                  <Badge tone="danger">{t('balances.hold.on')}</Badge>
                ) : (
                  <span className="text-neutral-300">—</span>
                ),
              enableGlobalFilter: false,
              meta: { exportValue: (row) => (row.creditHold ? 'Yes' : '') },
            } satisfies ColumnDef<BalanceRow>,
            {
              id: 'oldest',
              header: t('balances.col.oldest'),
              accessorFn: (row) => row.oldestDays ?? -1,
              cell: ({ row }) =>
                row.original.oldestDays === null
                  ? '—'
                  : t('balances.days', { count: row.original.oldestDays }),
              enableGlobalFilter: false,
              meta: {
                align: 'right' as const,
                exportValue: (row: BalanceRow) => (row.oldestDays === null ? '' : row.oldestDays),
              },
            } satisfies ColumnDef<BalanceRow>,
            {
              id: 'lastPayment',
              header: t('balances.col.lastPayment'),
              accessorFn: (row) => row.lastPaymentDate,
              cell: ({ row }) =>
                row.original.lastPaymentDate === ''
                  ? '—'
                  : formatDate(row.original.lastPaymentDate),
              enableGlobalFilter: false,
              meta: { exportValue: (row: BalanceRow) => row.lastPaymentDate },
            } satisfies ColumnDef<BalanceRow>,
          ]
        : []),
    ],
    [showCredit],
  );

  return (
    <DataTable
      columns={columns}
      data={rows}
      loading={loading}
      error={error}
      getRowId={(row) => row.partyId}
      onRowClick={(row) => navigate(`/balances/statement/${row.partyType}/${row.partyId}`)}
      onExport={onExport}
      toolbar={toolbar}
      selection={selection}
      exportFileName={exportFileName}
      pageSize={50}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
    />
  );
}
