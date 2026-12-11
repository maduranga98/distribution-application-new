import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { t, type MessageKey } from '../../lib/i18n';
import type { ImportAction, ImportPlan, ImportPlanRow } from '../../lib/productImport';
import { Badge, DataTable } from '../../ui';
import { rowDetails } from './rowDetails';

const TONES: Record<ImportAction, 'success' | 'accent' | 'neutral' | 'danger'> = {
  create: 'success',
  update: 'accent',
  unchanged: 'neutral',
  error: 'danger',
};

function actionLabel(action: ImportAction): string {
  return t(`products.import.action.${action}` as MessageKey);
}

export function ImportPreview({ plan }: { plan: ImportPlan }) {
  const columns = useMemo<ColumnDef<ImportPlanRow>[]>(
    () => [
      { id: 'row', header: t('products.import.col.row'), accessorFn: (row) => row.rowNumber },
      { id: 'code', header: t('products.import.col.code'), accessorFn: (row) => row.code },
      { id: 'name', header: t('products.import.col.name'), accessorFn: (row) => row.name },
      {
        id: 'action',
        header: t('products.import.col.action'),
        accessorFn: (row) => actionLabel(row.action),
        cell: ({ row }) => (
          <Badge tone={TONES[row.original.action]}>{actionLabel(row.original.action)}</Badge>
        ),
      },
      {
        id: 'prices',
        header: t('products.import.col.prices'),
        accessorFn: (row) => (row.priceChanged && row.action !== 'error' ? t('products.yes') : ''),
      },
      {
        id: 'details',
        header: t('products.import.col.details'),
        accessorFn: (row) => rowDetails(row),
        cell: ({ row }) => (
          <span className={row.original.action === 'error' ? 'text-red-700' : 'text-neutral-600'}>
            {rowDetails(row.original)}
          </span>
        ),
      },
    ],
    [],
  );

  return (
    <DataTable
      columns={columns}
      data={plan.rows}
      pageSize={50}
      exportFileName="product-import-preview"
      getRowId={(row) => String(row.rowNumber)}
    />
  );
}
