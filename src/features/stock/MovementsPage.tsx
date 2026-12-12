import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link, useSearchParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { formatLkr } from '../../lib/money';
import { useProducts } from '../../data/useProducts';
import {
  MOVEMENTS_LIMIT,
  useStockErrors,
  useStockLocationInfo,
  useStockMovements,
} from '../../data/useStock';
import { formatDateTime, toColomboDate } from '../../lib/dates';
import { t, type MessageKey } from '../../lib/i18n';
import type { StockMovement } from '../../lib/productHistory';
import {
  MOVEMENT_TYPES,
  NO_MOVEMENT_FILTERS,
  filterMovements,
  lossByMonth,
  type MovementFilters,
} from '../../lib/stock';
import { locationLabel, locationOptions } from '../../lib/stockLocations';
import { formatQuantity } from '../../lib/units';
import { Badge, Card, DataTable, DateRange, PageHeader, Select, Switch } from '../../ui';
import { ProductSelect } from './ProductSelect';
import { ReferenceLink } from './ReferenceLink';

function typeLabel(type: string): string {
  return type ? t(`stock.type.${type}` as MessageKey) : '—';
}

export function MovementsPage() {
  const session = useReadySession();
  const scope = session.role === 'distributor' ? session.distributorId : null;
  // Refused movements: staff and store see all, a distributor those that name it.
  const canSeeErrors = session.role !== 'rep';
  // Cost is the company's: only staff see loss values.
  const showValue = session.role === 'owner' || session.role === 'manager';
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState<MovementFilters>({
    ...NO_MOVEMENT_FILTERS,
    productId: params.get('product') ?? '',
    location: params.get('location') ?? '',
    registerOnly: params.get('register') === '1',
  });

  const movements = useStockMovements(session.companyId, {
    distributorId: scope,
    productId: filters.productId,
    from: filters.from,
    to: filters.to,
    registerOnly: filters.registerOnly,
  });
  const products = useProducts(session.companyId);
  const errors = useStockErrors(canSeeErrors ? session.companyId : null, scope);
  const info = useStockLocationInfo(session.companyId, scope);

  const productList = useMemo(() => (products.status === 'ready' ? products.rows : []), [products]);
  const productById = useMemo(
    () => new Map(productList.map((product) => [product.id, product])),
    [productList],
  );
  const rejected = useMemo(
    () => new Set(errors.status === 'ready' ? errors.rows.map((row) => row.id) : []),
    [errors],
  );
  const errorById = useMemo(
    () => new Map(errors.status === 'ready' ? errors.rows.map((row) => [row.id, row]) : []),
    [errors],
  );

  const rows = useMemo(
    () => (movements.status === 'ready' ? filterMovements(movements.rows, filters, rejected) : []),
    [movements, filters, rejected],
  );
  const options = useMemo(() => locationOptions(info.names), [info.names]);
  const lossMonths = useMemo(
    () =>
      filters.registerOnly
        ? lossByMonth(rows, (productId) => productById.get(productId)?.cost ?? 0, rejected)
        : [],
    [filters.registerOnly, rows, productById, rejected],
  );

  const update = (patch: Partial<MovementFilters>) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    const query = new URLSearchParams();
    if (next.productId) query.set('product', next.productId);
    if (next.location) query.set('location', next.location);
    if (next.registerOnly) query.set('register', '1');
    setParams(query, { replace: true });
  };

  const columns = useMemo<ColumnDef<StockMovement>[]>(
    () => [
      {
        id: 'when',
        header: t('stock.col.when'),
        accessorFn: (row) => row.createdAt?.getTime() ?? 0,
        cell: ({ row }) => (row.original.createdAt ? formatDateTime(row.original.createdAt) : '—'),
        enableGlobalFilter: false,
        meta: { exportValue: (row) => (row.createdAt ? toColomboDate(row.createdAt) : '') },
      },
      {
        id: 'type',
        header: t('stock.col.movementType'),
        accessorFn: (row) => typeLabel(row.type),
        cell: ({ row }) => <Badge>{typeLabel(row.original.type)}</Badge>,
      },
      {
        id: 'product',
        header: t('stock.col.product'),
        accessorFn: (row) => {
          const product = productById.get(row.productId);
          return product ? `${product.code} ${product.name}` : row.productId;
        },
        cell: ({ row }) => {
          const product = productById.get(row.original.productId);
          return product ? (
            <Link
              to={`/products/${product.id}`}
              onClick={(event) => event.stopPropagation()}
              className="text-neutral-900 hover:underline"
            >
              {product.code}
              <span className="ml-2 text-neutral-600">{product.name}</span>
            </Link>
          ) : (
            row.original.productId
          );
        },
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
        id: 'quantity',
        header: t('stock.col.qty'),
        accessorFn: (row) => row.qty,
        cell: ({ row }) => {
          const product = productById.get(row.original.productId);
          return product
            ? formatQuantity(row.original.qty, product.packSize, product.baseUnit)
            : String(row.original.qty);
        },
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => row.qty },
      },
      {
        id: 'reference',
        header: t('stock.col.reference'),
        accessorFn: (row) => row.refNo || row.refId,
        cell: ({ row }) => <ReferenceLink movement={row.original} />,
      },
      {
        id: 'who',
        header: t('stock.col.who'),
        accessorFn: (row) => row.createdByName || (row.createdBy === 'system' ? '' : row.createdBy),
        cell: ({ row }) =>
          row.original.createdByName ||
          (row.original.createdBy && row.original.createdBy !== 'system'
            ? row.original.createdBy
            : t('stock.who.system')),
      },
      {
        id: 'why',
        header: t('stock.col.why'),
        accessorFn: (row) => row.note,
        cell: ({ row }) => (
          <span className="block max-w-xs whitespace-normal text-neutral-600">
            {row.original.note || '—'}
          </span>
        ),
      },
      {
        id: 'status',
        header: t('stock.col.status'),
        accessorFn: (row) => (rejected.has(row.id) ? t('stock.status.rejected') : ''),
        cell: ({ row }) =>
          rejected.has(row.original.id) ? (
            <span title={errorById.get(row.original.id)?.message}>
              <Badge tone="danger">{t('stock.status.rejected')}</Badge>
            </span>
          ) : null,
      },
    ],
    [productById, info.names, rejected, errorById],
  );

  const loading = movements.status === 'loading' || products.status === 'loading' || info.loading;
  const failure =
    movements.status === 'error'
      ? movements.message
      : products.status === 'error'
        ? products.message
        : undefined;
  const filtered = Object.values({ ...filters, rejectedOnly: filters.rejectedOnly || '' }).some(
    Boolean,
  );
  const reachedLimit = movements.status === 'ready' && movements.rows.length >= MOVEMENTS_LIMIT;

  return (
    <>
      <Link
        to="/stock"
        className="mb-4 inline-block text-sm text-neutral-600 hover:text-neutral-900"
      >
        ← {t('stock.history.back')}
      </Link>
      <PageHeader title={t('stock.history.title')} description={t('stock.history.description')} />

      <div className="mb-4 grid gap-3 rounded-xl border border-neutral-200 bg-white p-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="md:col-span-2 xl:col-span-1">
          <span className="mb-1.5 block text-sm font-medium text-neutral-700">
            {t('stock.filter.product')}
          </span>
          <ProductSelect
            products={productList}
            value={filters.productId}
            onChange={(productId) => update({ productId })}
            placeholder={t('stock.filter.allProducts')}
          />
        </div>
        <div>
          <span className="mb-1.5 block text-sm font-medium text-neutral-700">
            {t('stock.filter.location')}
          </span>
          <Select
            aria-label={t('stock.filter.location')}
            value={filters.location}
            onChange={(event) => update({ location: event.target.value })}
            placeholder={t('stock.filter.allLocations')}
            options={options.map((option) => ({ value: option.value, label: option.label }))}
          />
        </div>
        <div>
          <span className="mb-1.5 block text-sm font-medium text-neutral-700">
            {t('stock.filter.type')}
          </span>
          <Select
            aria-label={t('stock.filter.type')}
            value={filters.type}
            onChange={(event) => update({ type: event.target.value })}
            placeholder={t('stock.filter.allTypes')}
            options={MOVEMENT_TYPES.map((type) => ({ value: type, label: typeLabel(type) }))}
          />
        </div>
        <div>
          <span className="mb-1.5 block text-sm font-medium text-neutral-700">
            {t('stock.filter.dates')}
          </span>
          <DateRange value={{ from: filters.from, to: filters.to }} onChange={update} />
        </div>
        <div className="md:col-span-2 xl:col-span-4">
          <Switch
            checked={filters.registerOnly}
            onChange={(registerOnly) => update({ registerOnly })}
            label={t('stock.filter.register')}
          />
        </div>
        {canSeeErrors && (
          <div className="md:col-span-2 xl:col-span-4">
            <Switch
              checked={filters.rejectedOnly}
              onChange={(rejectedOnly) => update({ rejectedOnly })}
              label={t('stock.filter.rejectedOnly')}
            />
          </div>
        )}
      </div>

      {filters.registerOnly && (
        <Card title={t('stock.register.title')} className="mb-4">
          {lossMonths.length === 0 ? (
            <p className="text-sm text-neutral-600">{t('stock.register.empty')}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-neutral-500">
                  <th className="py-1 font-medium">{t('stock.register.month')}</th>
                  <th className="py-1 text-right font-medium">{t('stock.register.entries')}</th>
                  <th className="py-1 text-right font-medium">{t('stock.register.units')}</th>
                  {showValue && (
                    <th className="py-1 text-right font-medium">{t('stock.register.loss')}</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {lossMonths.map((month) => (
                  <tr key={month.month} className="border-t border-neutral-100">
                    <td className="py-1.5">{month.month}</td>
                    <td className="py-1.5 text-right tabular-nums">{month.count}</td>
                    <td className="py-1.5 text-right tabular-nums">{month.qty}</td>
                    {showValue && (
                      <td className="py-1.5 text-right font-medium tabular-nums">
                        {formatLkr(month.value)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {showValue && (
            <p className="mt-2 text-xs text-neutral-500">{t('stock.register.costNote')}</p>
          )}
        </Card>
      )}

      <DataTable
        columns={columns}
        data={rows}
        loading={loading}
        error={failure}
        emptyTitle={filtered ? t('table.noResults') : t('stock.history.empty')}
        emptyDescription={filtered ? undefined : t('stock.history.emptyBody')}
        exportFileName="stock-movements"
        getRowId={(row) => row.id}
        pageSize={50}
      />
      {reachedLimit && (
        <p className="mt-2 text-sm text-neutral-500">
          {t('stock.history.limit', { count: MOVEMENTS_LIMIT })}
        </p>
      )}
    </>
  );
}
