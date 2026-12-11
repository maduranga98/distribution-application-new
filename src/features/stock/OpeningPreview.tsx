import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { t } from '../../lib/i18n';
import type { OpeningIssue, OpeningPlan, OpeningPlanRow } from '../../lib/openingImport';
import { Badge, DataTable } from '../../ui';

function describe(issues: readonly OpeningIssue[]): string {
  return issues
    .map((issue) =>
      issue.field === 'row'
        ? t(issue.key, issue.params)
        : t('stock.opening.field', {
            field: t(`stock.opening.col.${issue.field}` as const),
            message: t(issue.key, issue.params),
          }),
    )
    .join(' ');
}

export function OpeningPreview({ plan }: { plan: OpeningPlan }) {
  const columns = useMemo<ColumnDef<OpeningPlanRow>[]>(
    () => [
      { id: 'row', header: t('stock.opening.col.row'), accessorFn: (row) => row.rowNumber },
      { id: 'store', header: t('stock.opening.col.storeCode'), accessorFn: (row) => row.storeCode },
      {
        id: 'product',
        header: t('stock.opening.col.productCode'),
        accessorFn: (row) => row.productCode,
      },
      {
        id: 'qty',
        header: t('stock.opening.col.qty'),
        accessorFn: (row) => row.qty,
        meta: { align: 'right' },
      },
      {
        id: 'result',
        header: t('stock.opening.col.result'),
        accessorFn: (row) =>
          row.issues.length === 0 ? t('stock.opening.ok') : t('stock.opening.error'),
        cell: ({ row }) =>
          row.original.issues.length === 0 ? (
            <Badge tone="success">{t('stock.opening.ok')}</Badge>
          ) : (
            <Badge tone="danger">{t('stock.opening.error')}</Badge>
          ),
      },
      {
        id: 'details',
        header: t('stock.opening.col.details'),
        accessorFn: (row) => describe(row.issues),
        cell: ({ row }) => <span className="text-red-700">{describe(row.original.issues)}</span>,
      },
    ],
    [],
  );

  return (
    <DataTable
      columns={columns}
      data={plan.rows}
      pageSize={50}
      exportFileName="opening-stock-preview"
      getRowId={(row) => String(row.rowNumber)}
    />
  );
}
