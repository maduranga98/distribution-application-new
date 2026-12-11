import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import type { ImportAction, ImportPlan, ImportPlanRow } from '../../lib/customerImport';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { Badge, DataTable } from '../../ui';
import { rowDetails } from './rowDetails';

const TONES: Record<ImportAction, 'success' | 'accent' | 'neutral' | 'danger'> = {
  create: 'success',
  update: 'accent',
  unchanged: 'neutral',
  error: 'danger',
};

function actionLabel(action: ImportAction): string {
  return t(`customers.import.action.${action}`);
}

export function ImportPreview({ plan }: { plan: ImportPlan }) {
  const columns = useMemo<ColumnDef<ImportPlanRow>[]>(
    () => [
      { id: 'row', header: t('customers.import.col.row'), accessorFn: (row) => row.rowNumber },
      { id: 'code', header: t('customers.import.col.code'), accessorFn: (row) => row.code },
      { id: 'name', header: t('customers.import.col.name'), accessorFn: (row) => row.name },
      {
        id: 'action',
        header: t('customers.import.col.action'),
        accessorFn: (row) => actionLabel(row.action),
        cell: ({ row }) => (
          <Badge tone={TONES[row.original.action]}>{actionLabel(row.original.action)}</Badge>
        ),
      },
      {
        id: 'opening',
        header: t('customers.import.col.opening'),
        accessorFn: (row) => row.openingBalance ?? 0,
        cell: ({ row }) =>
          row.original.openingBalance === null ? '' : formatLkr(row.original.openingBalance),
        meta: {
          align: 'right',
          exportValue: (row) =>
            row.openingBalance === null ? '' : centsToDecimal(row.openingBalance),
        },
      },
      {
        id: 'details',
        header: t('customers.import.col.details'),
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
      exportFileName="customer-import-preview"
      getRowId={(row) => String(row.rowNumber)}
    />
  );
}
