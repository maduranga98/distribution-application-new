import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import type { ImportAction, ImportPlan, ImportPlanRow } from '../../lib/distributorImport';
import { t } from '../../lib/i18n';
import { Badge, DataTable } from '../../ui';
import { rowDetails } from './rowDetails';

const TONES: Record<ImportAction, 'success' | 'accent' | 'neutral' | 'danger'> = {
  create: 'success',
  update: 'accent',
  unchanged: 'neutral',
  error: 'danger',
};

function actionLabel(action: ImportAction): string {
  return t(`distributors.import.action.${action}`);
}

export function ImportPreview({ plan }: { plan: ImportPlan }) {
  const columns = useMemo<ColumnDef<ImportPlanRow>[]>(
    () => [
      {
        id: 'row',
        header: t('distributors.import.col.row'),
        accessorFn: (row) => row.rowNumber,
      },
      { id: 'code', header: t('distributors.import.col.code'), accessorFn: (row) => row.code },
      { id: 'name', header: t('distributors.import.col.name'), accessorFn: (row) => row.name },
      {
        id: 'action',
        header: t('distributors.import.col.action'),
        accessorFn: (row) => actionLabel(row.action),
        cell: ({ row }) => (
          <Badge tone={TONES[row.original.action]}>{actionLabel(row.original.action)}</Badge>
        ),
      },
      {
        id: 'details',
        header: t('distributors.import.col.details'),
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
      exportFileName="distributor-import-preview"
      getRowId={(row) => String(row.rowNumber)}
    />
  );
}
