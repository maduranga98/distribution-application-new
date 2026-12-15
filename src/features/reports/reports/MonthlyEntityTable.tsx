import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { t } from '../../../lib/i18n';
import { formatLkr } from '../../../lib/money';
import { changeInBasisPoints, type EntityRow } from '../../../lib/monthlySales';
import { Card, DataTable } from '../../../ui';
import { formatChange } from './monthlyFormat';

export type NamedEntityRow = EntityRow & { name: string };

type Props = { title: string; firstHeader: string; rows: readonly NamedEntityRow[]; previousLabel: string };

/** Sales for each rep or route in the month, with net sales against the month before. */
export function MonthlyEntityTable({ title, firstHeader, rows, previousLabel }: Props) {
  const columns = useMemo<ColumnDef<NamedEntityRow>[]>(() => {
    const right = { align: 'right' as const };
    return [
      { id: 'name', header: firstHeader, accessorFn: (row) => row.name },
      {
        id: 'bills',
        header: t('reports.col.bills'),
        accessorFn: (row) => row.figures.billsCount,
        meta: right,
      },
      {
        id: 'sales',
        header: t('reports.col.sales'),
        accessorFn: (row) => row.figures.sales,
        cell: ({ row }) => formatLkr(row.original.figures.sales),
        meta: right,
      },
      {
        id: 'collections',
        header: t('reports.col.collections'),
        accessorFn: (row) => row.figures.collections,
        cell: ({ row }) => formatLkr(row.original.figures.collections),
        meta: right,
      },
      {
        id: 'net',
        header: t('reports.col.net'),
        accessorFn: (row) => row.figures.netSales,
        cell: ({ row }) => formatLkr(row.original.figures.netSales),
        meta: right,
      },
      {
        id: 'previous',
        header: previousLabel,
        accessorFn: (row) => row.previous.netSales,
        cell: ({ row }) => formatLkr(row.original.previous.netSales),
        meta: right,
      },
      {
        id: 'change',
        header: t('reports.monthly.change'),
        accessorFn: (row) => changeInBasisPoints(row.figures.netSales, row.previous.netSales) ?? 0,
        cell: ({ row }) =>
          formatChange(changeInBasisPoints(row.original.figures.netSales, row.original.previous.netSales)),
        meta: right,
      },
    ];
  }, [firstHeader, previousLabel]);

  return (
    <Card title={title} flush>
      <DataTable<NamedEntityRow>
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        emptyTitle={t('reports.empty.title')}
        emptyDescription={t('reports.empty.body')}
        pageSize={20}
      />
    </Card>
  );
}
