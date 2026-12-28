import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { setProductsActive } from '../../data/productsWrite';
import { useCatalog, useProducts } from '../../data/useProducts';
import { nameLookup, sortCatalog } from '../../lib/catalog';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { filterProducts, sortProducts, type Product, type StatusFilter } from '../../lib/products';
import { unitLabel } from '../../lib/units';
import { Button, ConfirmDialog, DataTable, PageHeader, Select, useToast } from '../../ui';
import { BulkBar } from './BulkBar';
import { BulkCategoryModal } from './BulkCategoryModal';
import { BulkPriceModal } from './BulkPriceModal';
import { CatalogListsModal } from './CatalogListsModal';
import { ProductFormModal } from './ProductFormModal';
import { StatusBadge } from './StatusBadge';

type Dialog = 'create' | 'catalog' | 'category' | 'price' | 'deactivate' | null;

function moneyColumn(
  id: string,
  header: string,
  read: (product: Product) => number,
): ColumnDef<Product> {
  return {
    id,
    header,
    accessorFn: read,
    cell: ({ row }) => formatLkr(read(row.original)),
    enableGlobalFilter: false,
    meta: { align: 'right', exportValue: (row) => centsToDecimal(read(row)) },
  };
}

export function ProductsPage() {
  const session = useReadySession();
  const navigate = useNavigate();
  const toast = useToast();
  const canWrite = useCan('masterData.write');
  const canAdjust = useCan('stock.adjust');
  const state = useProducts(session.companyId);
  const categoryState = useCatalog(session.companyId, 'categories');
  const brandState = useCatalog(session.companyId, 'brands');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [status, setStatus] = useState<StatusFilter>('all');
  const [categoryId, setCategoryId] = useState('');
  const [brandId, setBrandId] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const all = useMemo(() => (state.status === 'ready' ? sortProducts(state.rows) : []), [state]);
  const categories = useMemo(
    () => (categoryState.status === 'ready' ? sortCatalog(categoryState.rows) : []),
    [categoryState],
  );
  const brands = useMemo(
    () => (brandState.status === 'ready' ? sortCatalog(brandState.rows) : []),
    [brandState],
  );
  const categoryNames = useMemo(() => nameLookup(categories), [categories]);
  const brandNames = useMemo(() => nameLookup(brands), [brands]);
  const filtered = useMemo(
    () => filterProducts(all, { status, categoryId, brandId }),
    [all, status, categoryId, brandId],
  );
  const selectedProducts = useMemo(
    () => all.filter((item) => selected.has(item.id)),
    [all, selected],
  );

  const columns = useMemo<ColumnDef<Product>[]>(
    () => [
      {
        id: 'code',
        header: t('products.col.code'),
        accessorFn: (row) => row.code,
        cell: ({ row }) => (
          <span className="font-medium text-neutral-900">{row.original.code}</span>
        ),
      },
      {
        id: 'name',
        header: t('products.col.name'),
        accessorFn: (row) => row.name,
        cell: ({ row }) => (
          <div className="min-w-40">
            <p className="text-neutral-900">{row.original.name}</p>
            {row.original.nameSi && (
              <p lang="si" className="text-xs text-neutral-500">
                {row.original.nameSi}
              </p>
            )}
          </div>
        ),
      },
      {
        id: 'category',
        header: t('products.col.category'),
        accessorFn: (row) => categoryNames.get(row.categoryId) ?? '',
        enableGlobalFilter: false,
      },
      {
        id: 'brand',
        header: t('products.col.brand'),
        accessorFn: (row) => brandNames.get(row.brandId) ?? '',
        enableGlobalFilter: false,
      },
      {
        id: 'unit',
        header: t('products.col.unit'),
        accessorFn: (row) => unitLabel(row.baseUnit),
        enableGlobalFilter: false,
      },
      {
        id: 'packSize',
        header: t('products.col.packSize'),
        accessorFn: (row) => row.packSize,
        enableGlobalFilter: false,
        meta: { align: 'right' },
      },
      {
        id: 'barcode',
        header: t('products.col.barcode'),
        accessorFn: (row) => row.barcode,
        cell: ({ row }) => <span className="tabular-nums">{row.original.barcode}</span>,
      },
      // The purchase cost is for the people who manage master data.
      ...(canWrite ? [moneyColumn('cost', t('products.col.cost'), (row) => row.cost)] : []),
      moneyColumn('companyPrice', t('products.col.companyPrice'), (row) => row.companyPrice),
      moneyColumn(
        'distributorPrice',
        t('products.col.distributorPrice'),
        (row) => row.distributorPrice,
      ),
      moneyColumn('mrp', t('products.col.mrp'), (row) => row.mrp),
      {
        id: 'status',
        header: t('products.col.status'),
        accessorFn: (row) =>
          row.active ? t('products.status.active') : t('products.status.inactive'),
        cell: ({ row }) => <StatusBadge active={row.original.active} />,
        enableGlobalFilter: false,
      },
    ],
    [categoryNames, brandNames, canWrite],
  );

  const actor = {
    uid: session.user.uid,
    email: session.user.email,
    displayName: session.user.displayName,
    role: session.role,
  };

  const setActive = async (active: boolean) => {
    setBusy(true);
    try {
      const changed = await setProductsActive({
        companyId: session.companyId,
        actor,
        products: selectedProducts,
        active,
      });
      toast.show(
        t(active ? 'products.bulk.activated' : 'products.bulk.deactivated', { count: changed }),
        {
          tone: 'success',
        },
      );
      setSelected(new Set());
    } catch {
      toast.show(t('products.error.save'), { tone: 'error' });
    } finally {
      setBusy(false);
      setDialog(null);
    }
  };

  const newButton = canWrite ? (
    <Button onClick={() => setDialog('create')}>{t('products.new')}</Button>
  ) : undefined;
  const empty = state.status === 'ready' && all.length === 0;

  return (
    <>
      <PageHeader
        title={t('products.title')}
        description={t('products.description')}
        actions={
          <>
            <Button variant="secondary" onClick={() => setDialog('catalog')}>
              {t('products.catalog.manage')}
            </Button>
            <Link
              to="/products/price-lists"
              className="inline-flex h-10 items-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-900 hover:bg-neutral-50"
            >
              {t('products.priceLists.link')}
            </Link>
            {canWrite && (
              <Button variant="secondary" onClick={() => navigate('/products/import')}>
                {t('products.import')}
              </Button>
            )}
            {canAdjust && (
              <Link
                to="/stock/add"
                className="inline-flex h-10 items-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-900 hover:bg-neutral-50"
              >
                {t('stock.add.open')}
              </Link>
            )}
            {newButton}
          </>
        }
      />

      {canWrite && selectedProducts.length > 0 && (
        <BulkBar
          count={selectedProducts.length}
          busy={busy}
          onActivate={() => void setActive(true)}
          onDeactivate={() => setDialog('deactivate')}
          onCategory={() => setDialog('category')}
          onPrice={() => setDialog('price')}
          onClear={() => setSelected(new Set())}
        />
      )}

      <DataTable
        columns={columns}
        data={filtered}
        loading={state.status === 'loading'}
        error={state.status === 'error' ? state.message : undefined}
        emptyTitle={empty ? t('products.empty.title') : t('table.noResults')}
        emptyDescription={empty ? t('products.empty.body') : undefined}
        emptyAction={empty ? newButton : undefined}
        exportFileName="products"
        getRowId={(row) => row.id}
        onRowClick={(row) => navigate(`/products/${row.id}`)}
        selection={canWrite ? { selectedIds: selected, onChange: setSelected } : undefined}
        toolbar={
          <>
            <div className="w-44">
              <Select
                aria-label={t('products.filter.category')}
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
                placeholder={t('products.filter.allCategories')}
                options={categories.map((item) => ({ value: item.id, label: item.name }))}
              />
            </div>
            <div className="w-40">
              <Select
                aria-label={t('products.filter.brand')}
                value={brandId}
                onChange={(event) => setBrandId(event.target.value)}
                placeholder={t('products.filter.allBrands')}
                options={brands.map((item) => ({ value: item.id, label: item.name }))}
              />
            </div>
            <div className="w-36">
              <Select
                aria-label={t('products.filter.status')}
                value={status}
                onChange={(event) => setStatus(event.target.value as StatusFilter)}
                options={[
                  { value: 'all', label: t('products.filter.all') },
                  { value: 'active', label: t('products.status.active') },
                  { value: 'inactive', label: t('products.status.inactive') },
                ]}
              />
            </div>
          </>
        }
      />

      <ProductFormModal
        open={dialog === 'create'}
        onClose={() => setDialog(null)}
        product={null}
        products={all}
        onSaved={(id) => navigate(`/products/${id}`)}
      />
      <CatalogListsModal
        open={dialog === 'catalog'}
        onClose={() => setDialog(null)}
        canWrite={canWrite}
      />
      <BulkCategoryModal
        open={dialog === 'category'}
        onClose={() => setDialog(null)}
        products={selectedProducts}
        onDone={() => setSelected(new Set())}
      />
      <BulkPriceModal
        open={dialog === 'price'}
        onClose={() => setDialog(null)}
        products={selectedProducts}
        onDone={() => setSelected(new Set())}
      />
      <ConfirmDialog
        open={dialog === 'deactivate'}
        title={t('products.bulk.deactivateTitle', { count: selectedProducts.length })}
        message={t('products.bulk.deactivateBody')}
        confirmLabel={t('products.bulk.deactivate')}
        destructive
        loading={busy}
        onConfirm={() => void setActive(false)}
        onCancel={() => setDialog(null)}
      />
    </>
  );
}
