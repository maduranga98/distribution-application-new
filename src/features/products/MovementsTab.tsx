import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useReadySession } from '../../app/session-context';
import { RECORDS_LIMIT, useProductMovements } from '../../data/useProductRecords';
import { formatDateTime, toColomboDate } from '../../lib/dates';
import { humanizeStatus } from '../../lib/distributorDocs';
import { t } from '../../lib/i18n';
import type { StockMovement } from '../../lib/productHistory';
import type { Product } from '../../lib/products';
import { formatQuantity } from '../../lib/units';
import { Badge, DataTable } from '../../ui';
import { locationName } from './locations';
import { useLocationNames } from './useLocationNames';

/** The latest stock movements of one product. Read-only: written by Cloud Functions. */
export function MovementsTab({ product }: { product: Product }) {
  const session = useReadySession();
  const state = useProductMovements(session.companyId, product.id);
  const names = useLocationNames(session.companyId);

  const rows = useMemo(() => (state.status === 'ready' ? state.rows : []), [state]);

  const columns = useMemo<ColumnDef<StockMovement>[]>(
    () => [
      {
        id: 'when',
        header: t('products.movements.when'),
        accessorFn: (row) => row.createdAt?.getTime() ?? 0,
        cell: ({ row }) => (row.original.createdAt ? formatDateTime(row.original.createdAt) : '—'),
        meta: { exportValue: (row) => (row.createdAt ? toColomboDate(row.createdAt) : '') },
      },
      {
        id: 'type',
        header: t('products.movements.type'),
        accessorFn: (row) => humanizeStatus(row.type),
        cell: ({ row }) =>
          row.original.type ? <Badge>{humanizeStatus(row.original.type)}</Badge> : '—',
      },
      {
        id: 'location',
        header: t('products.stock.location'),
        accessorFn: (row) => locationName(row, names),
      },
      {
        id: 'reference',
        header: t('products.movements.reference'),
        accessorFn: (row) => row.reference,
      },
      {
        id: 'quantity',
        header: t('products.movements.quantity'),
        accessorFn: (row) => row.qty,
        cell: ({ row }) => {
          const qty = row.original.qty;
          return (
            <span className={qty < 0 ? 'text-red-600' : 'text-green-700'}>
              {qty > 0 ? '+' : ''}
              {formatQuantity(qty, product.packSize, product.baseUnit)}
            </span>
          );
        },
        meta: { align: 'right', exportValue: (row) => row.qty },
      },
    ],
    [names, product.packSize, product.baseUnit],
  );

  return (
    <div>
      <DataTable
        columns={columns}
        data={rows}
        loading={state.status === 'loading'}
        error={state.status === 'error' ? state.message : undefined}
        emptyTitle={t('products.movements.empty')}
        emptyDescription={t('products.movements.emptyBody')}
        exportFileName="product-movements"
        getRowId={(row) => row.id}
      />
      {rows.length >= RECORDS_LIMIT && (
        <p className="mt-2 text-sm text-neutral-500">
          {t('products.records.latest', { count: RECORDS_LIMIT })}
        </p>
      )}
    </div>
  );
}
