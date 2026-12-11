import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useReadySession } from '../../app/session-context';
import { RECORDS_LIMIT, useProductMovements } from '../../data/useProductRecords';
import { useStockLocationInfo } from '../../data/useStock';
import { formatDateTime, toColomboDate } from '../../lib/dates';
import { t, type MessageKey } from '../../lib/i18n';
import type { StockMovement } from '../../lib/productHistory';
import type { Product } from '../../lib/products';
import { locationLabel } from '../../lib/stockLocations';
import { formatQuantity } from '../../lib/units';
import { Badge, DataTable } from '../../ui';
import { ReferenceLink } from '../stock/ReferenceLink';

/** The latest stock movements of one product. Read-only: posted by the stock functions and forms. */
export function MovementsTab({ product }: { product: Product }) {
  const session = useReadySession();
  const state = useProductMovements(session.companyId, product.id);
  const info = useStockLocationInfo(
    session.companyId,
    session.role === 'distributor' ? session.distributorId : null,
  );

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
        accessorFn: (row) => (row.type ? t(`stock.type.${row.type}` as MessageKey) : ''),
        cell: ({ row }) =>
          row.original.type ? (
            <Badge>{t(`stock.type.${row.original.type}` as MessageKey)}</Badge>
          ) : (
            '—'
          ),
      },
      {
        id: 'from',
        header: t('stock.col.from'),
        accessorFn: (row) => locationLabel(row.fromLocation, info.names),
      },
      {
        id: 'to',
        header: t('stock.col.to'),
        accessorFn: (row) => locationLabel(row.toLocation, info.names),
      },
      {
        id: 'reference',
        header: t('products.movements.reference'),
        accessorFn: (row) => row.refNo || row.refId,
        cell: ({ row }) => <ReferenceLink movement={row.original} />,
      },
      {
        id: 'quantity',
        header: t('products.movements.quantity'),
        accessorFn: (row) => row.qty,
        cell: ({ row }) => formatQuantity(row.original.qty, product.packSize, product.baseUnit),
        meta: { align: 'right', exportValue: (row) => row.qty },
      },
    ],
    [info.names, product.packSize, product.baseUnit],
  );

  return (
    <div>
      <DataTable
        columns={columns}
        data={rows}
        loading={state.status === 'loading' || info.loading}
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
