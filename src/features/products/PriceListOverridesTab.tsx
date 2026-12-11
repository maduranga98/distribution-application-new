import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useReadySession } from '../../app/session-context';
import { usePriceListItems } from '../../data/usePriceLists';
import { useProducts } from '../../data/useProducts';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { indexOverrides, type PriceList, type PriceListItem } from '../../lib/priceLists';
import { sortProducts, type Product } from '../../lib/products';
import { Button, DataTable } from '../../ui';
import { OverrideFormModal } from './OverrideFormModal';
import { ProductPickerModal } from './ProductPickerModal';

type Row = { item: PriceListItem; product: Product };

type Editing = { product: Product; existing: PriceListItem | null } | null;

function priceCell(override: number | null, standard: number) {
  return override === null ? (
    <span className="text-neutral-400">{formatLkr(standard)}</span>
  ) : (
    <span className="font-medium text-neutral-900">{formatLkr(override)}</span>
  );
}

/** The products with their own price on this list. */
export function PriceListOverridesTab({ list, canWrite }: { list: PriceList; canWrite: boolean }) {
  const session = useReadySession();
  const items = usePriceListItems(session.companyId, list.id);
  const products = useProducts(session.companyId);
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);

  const allProducts = useMemo(
    () => (products.status === 'ready' ? sortProducts(products.rows) : []),
    [products],
  );
  const everyItem = useMemo(() => (items.status === 'ready' ? items.rows : []), [items]);
  const active = useMemo(() => indexOverrides(everyItem), [everyItem]);
  const rows = useMemo<Row[]>(() => {
    const byId = new Map(allProducts.map((item) => [item.id, item]));
    const result: Row[] = [];
    for (const item of active.values()) {
      const product = byId.get(item.productId);
      if (product) result.push({ item, product });
    }
    return result.sort((a, b) => a.product.code.localeCompare(b.product.code));
  }, [active, allProducts]);
  const pickable = useMemo(
    () => allProducts.filter((item) => item.active && !active.has(item.id)),
    [allProducts, active],
  );

  const columns = useMemo<ColumnDef<Row>[]>(
    () => [
      {
        id: 'code',
        header: t('products.col.code'),
        accessorFn: (row) => row.product.code,
        cell: ({ row }) => <span className="font-medium">{row.original.product.code}</span>,
      },
      { id: 'name', header: t('products.col.name'), accessorFn: (row) => row.product.name },
      {
        id: 'companyPrice',
        header: t('products.col.companyPrice'),
        accessorFn: (row) => row.item.companyPrice ?? row.product.companyPrice,
        cell: ({ row }) =>
          priceCell(row.original.item.companyPrice, row.original.product.companyPrice),
        enableGlobalFilter: false,
        meta: {
          align: 'right',
          exportValue: (row) => centsToDecimal(row.item.companyPrice ?? row.product.companyPrice),
        },
      },
      {
        id: 'distributorPrice',
        header: t('products.col.distributorPrice'),
        accessorFn: (row) => row.item.distributorPrice ?? row.product.distributorPrice,
        cell: ({ row }) =>
          priceCell(row.original.item.distributorPrice, row.original.product.distributorPrice),
        enableGlobalFilter: false,
        meta: {
          align: 'right',
          exportValue: (row) =>
            centsToDecimal(row.item.distributorPrice ?? row.product.distributorPrice),
        },
      },
      {
        id: 'mrp',
        header: t('products.col.mrp'),
        accessorFn: (row) => row.product.mrp,
        cell: ({ row }) => formatLkr(row.original.product.mrp),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.product.mrp) },
      },
    ],
    [],
  );

  const addButton = canWrite ? (
    <Button onClick={() => setPicking(true)}>{t('products.overrides.add')}</Button>
  ) : undefined;
  const empty = items.status === 'ready' && rows.length === 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-neutral-600">{t('products.overrides.intro')}</p>
        {!empty && addButton}
      </div>
      <DataTable
        columns={columns}
        data={rows}
        loading={items.status === 'loading' || products.status === 'loading'}
        error={
          items.status === 'error'
            ? items.message
            : products.status === 'error'
              ? products.message
              : undefined
        }
        emptyTitle={t('products.overrides.empty.title')}
        emptyDescription={t('products.overrides.empty.body')}
        emptyAction={addButton}
        exportFileName="price-list-overrides"
        getRowId={(row) => row.item.id}
        onRowClick={
          canWrite ? (row) => setEditing({ product: row.product, existing: row.item }) : undefined
        }
      />
      <ProductPickerModal
        open={picking}
        onClose={() => setPicking(false)}
        products={pickable}
        onPick={(product) => {
          setPicking(false);
          // A removed override for this product is brought back rather than duplicated.
          const previous =
            everyItem.find((item) => item.productId === product.id && !item.active) ?? null;
          setEditing({ product, existing: previous });
        }}
      />
      {editing && (
        <OverrideFormModal
          list={list}
          product={editing.product}
          existing={editing.existing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
