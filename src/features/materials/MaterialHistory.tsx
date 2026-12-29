import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useMaterialMovements } from '../../data/useMaterials';
import { formatDateTime } from '../../lib/dates';
import { t, type MessageKey } from '../../lib/i18n';
import type { MaterialMovement } from '../../lib/materialHistory';
import { formatMaterialQty, type Material } from '../../lib/materials';
import type { Store } from '../../lib/stores';
import { DataTable } from '../../ui';

type Props = {
  companyId: string;
  materials: readonly Material[];
  stores: readonly Store[];
};

export function MaterialHistory({ companyId, materials, stores }: Props) {
  const movements = useMaterialMovements(companyId);
  const columns = useMemo<ColumnDef<MaterialMovement>[]>(() => {
    const byId = new Map(materials.map((item) => [item.id, item]));
    const storeName = new Map(stores.map((store) => [store.id, store.name]));
    return [
      {
        id: 'when',
        header: t('materials.col.when'),
        accessorFn: (row) => row.createdAt?.getTime() ?? 0,
        cell: ({ row }) => (row.original.createdAt ? formatDateTime(row.original.createdAt) : '—'),
        enableGlobalFilter: false,
      },
      {
        id: 'kind',
        header: t('materials.col.kind'),
        accessorFn: (row) => t(`materials.kind.${row.kind}` as MessageKey),
      },
      {
        id: 'material',
        header: t('materials.col.name'),
        accessorFn: (row) => byId.get(row.materialId)?.name ?? row.materialId,
      },
      {
        id: 'quantity',
        header: t('materials.col.quantity'),
        accessorFn: (row) => row.delta,
        cell: ({ row }) => (
          <span className={row.original.delta < 0 ? 'text-red-600' : 'text-neutral-900'}>
            {row.original.delta > 0 ? '+' : ''}
            {formatMaterialQty(
              row.original.delta,
              byId.get(row.original.materialId)?.unit ?? 'pcs',
            )}
          </span>
        ),
        enableGlobalFilter: false,
        meta: { align: 'right' },
      },
      {
        id: 'store',
        header: t('materials.col.store'),
        accessorFn: (row) => storeName.get(row.storeId) ?? row.storeId,
      },
      {
        id: 'note',
        header: t('materials.col.note'),
        accessorFn: (row) => [row.supplier, row.note].filter(Boolean).join(' · '),
      },
      { id: 'by', header: t('materials.col.by'), accessorFn: (row) => row.createdByName },
    ];
  }, [materials, stores]);

  return (
    <DataTable
      columns={columns}
      data={movements.status === 'ready' ? movements.rows : []}
      loading={movements.status === 'loading'}
      error={movements.status === 'error' ? movements.message : undefined}
      emptyTitle={t('materials.history.empty')}
      exportFileName="raw-material-history"
      getRowId={(row) => row.id}
    />
  );
}
