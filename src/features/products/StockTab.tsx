import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useReadySession } from '../../app/session-context';
import { useProductStock } from '../../data/useProductRecords';
import { t } from '../../lib/i18n';
import { isBelowReorder, totalStock, type StockBalance } from '../../lib/productHistory';
import type { Product } from '../../lib/products';
import { formatQuantityWithTotal } from '../../lib/units';
import { Badge, Card, DataTable } from '../../ui';
import { locationName, locationTypeLabel } from './locations';
import { useLocationNames } from './useLocationNames';

/** Stock of one product at each location. Read-only: balances are written by Cloud Functions. */
export function StockTab({ product }: { product: Product }) {
  const session = useReadySession();
  const state = useProductStock(session.companyId, product.id);
  const names = useLocationNames(session.companyId);

  const rows = useMemo(
    () =>
      state.status === 'ready'
        ? [...state.rows].sort((a, b) => b.qty - a.qty || a.locationId.localeCompare(b.locationId))
        : [],
    [state],
  );
  const total = totalStock(rows);
  const low = isBelowReorder(total, product.reorderLevel);

  const columns = useMemo<ColumnDef<StockBalance>[]>(
    () => [
      {
        id: 'location',
        header: t('products.stock.location'),
        accessorFn: (row) => locationName(row, names),
        cell: ({ row }) => (
          <span className="font-medium text-neutral-900">{locationName(row.original, names)}</span>
        ),
      },
      {
        id: 'type',
        header: t('products.stock.type'),
        accessorFn: (row) => locationTypeLabel(row.locationType),
      },
      {
        id: 'quantity',
        header: t('products.stock.quantity'),
        accessorFn: (row) => row.qty,
        cell: ({ row }) => (
          <span className={row.original.qty < 0 ? 'text-red-600' : undefined}>
            {formatQuantityWithTotal(row.original.qty, product.packSize, product.baseUnit)}
          </span>
        ),
        meta: { align: 'right', exportValue: (row) => row.qty },
      },
    ],
    [names, product.packSize, product.baseUnit],
  );

  return (
    <div className="flex flex-col gap-4">
      {state.status === 'ready' && rows.length > 0 && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm text-neutral-500">{t('products.stock.total')}</p>
              <p className="text-xl font-semibold tabular-nums">
                {formatQuantityWithTotal(total, product.packSize, product.baseUnit)}
              </p>
            </div>
            {low && <Badge tone="warning">{t('products.stock.belowReorder')}</Badge>}
          </div>
        </Card>
      )}
      <DataTable
        columns={columns}
        data={rows}
        loading={state.status === 'loading'}
        error={state.status === 'error' ? state.message : undefined}
        emptyTitle={t('products.stock.empty')}
        emptyDescription={t('products.stock.emptyBody')}
        exportFileName="product-stock"
        getRowId={(row) => row.id}
      />
    </div>
  );
}
