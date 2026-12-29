import { Suspense, lazy, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { setProductsActive } from '../../data/productsWrite';
import { useCatalog, useProduct, useProducts } from '../../data/useProducts';
import { nameLookup } from '../../lib/catalog';
import { t } from '../../lib/i18n';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  Spinner,
  Tabs,
  useToast,
  type TabItem,
} from '../../ui';
import { MovementsTab } from './MovementsTab';
import { OverviewTab } from './OverviewTab';
import { PriceHistoryTab } from './PriceHistoryTab';
import { ProductFormModal } from './ProductFormModal';
import { StatusBadge } from './StatusBadge';
import { StockTab } from './StockTab';

// Loaded only when the company side opens the costing tab.
const CostingTab = lazy(() =>
  import('../costing/CostingTab').then((m) => ({ default: m.CostingTab })),
);

type Dialog = 'edit' | 'deactivate' | null;

function BackLink() {
  return (
    <Link
      to="/products"
      className="mb-4 inline-block text-sm text-neutral-600 hover:text-neutral-900"
    >
      ← {t('products.detail.back')}
    </Link>
  );
}

export function ProductDetailPage() {
  const { id = '' } = useParams();
  const session = useReadySession();
  const toast = useToast();
  const canWrite = useCan('masterData.write');
  const canAdjust = useCan('stock.adjust');
  const canCost = useCan('costing.manage');
  const state = useProduct(session.companyId, id);
  const list = useProducts(session.companyId);
  const categories = useCatalog(session.companyId, 'categories');
  const brands = useCatalog(session.companyId, 'brands');
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);

  if (state.status === 'loading') {
    return (
      <div className="flex justify-center py-24 text-neutral-500">
        <Spinner size="lg" />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <>
        <BackLink />
        <EmptyState title={t('products.detail.error')} description={state.message} />
      </>
    );
  }
  if (state.status === 'missing') {
    return (
      <>
        <BackLink />
        <EmptyState
          title={t('products.detail.notFoundTitle')}
          description={t('products.detail.notFoundBody')}
        />
      </>
    );
  }

  const product = state.value;
  const categoryName =
    categories.status === 'ready'
      ? (nameLookup(categories.rows).get(product.categoryId) ?? '')
      : '';
  const brandName =
    brands.status === 'ready' ? (nameLookup(brands.rows).get(product.brandId) ?? '') : '';

  const setActive = async (active: boolean) => {
    setBusy(true);
    try {
      await setProductsActive({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        products: [product],
        active,
        source: 'form',
      });
      toast.show(t(active ? 'products.detail.reactivated' : 'products.detail.deactivated'), {
        tone: 'success',
      });
    } catch {
      toast.show(t('products.error.save'), { tone: 'error' });
    } finally {
      setBusy(false);
      setDialog(null);
    }
  };

  const items: TabItem[] = [
    {
      value: 'overview',
      label: t('products.tab.overview'),
      content: (
        <OverviewTab
          product={product}
          categoryName={categoryName}
          brandName={brandName}
          showCost={canWrite}
        />
      ),
    },
    {
      value: 'prices',
      label: t('products.tab.prices'),
      content: <PriceHistoryTab parent="products" parentId={product.id} />,
    },
    {
      value: 'stock',
      label: t('products.tab.stock'),
      content: <StockTab product={product} />,
    },
    {
      value: 'movements',
      label: t('products.tab.movements'),
      content: <MovementsTab product={product} />,
    },
    ...(canCost
      ? [
          {
            value: 'costing',
            label: t('products.tab.costing'),
            content: (
              <Suspense
                fallback={
                  <div className="flex justify-center py-16 text-neutral-500">
                    <Spinner size="lg" />
                  </div>
                }
              >
                <CostingTab product={product} />
              </Suspense>
            ),
          },
        ]
      : []),
  ];
  const requested = params.get('tab') ?? 'overview';
  const tab = items.some((item) => item.value === requested) ? requested : 'overview';

  return (
    <>
      <BackLink />
      <PageHeader
        title={product.name}
        description={[product.code, categoryName, brandName].filter(Boolean).join(' · ')}
        actions={
          <>
            <StatusBadge active={product.active} />
            {canAdjust && product.active && (
              <Link
                to={`/stock/add?product=${encodeURIComponent(product.id)}`}
                className="inline-flex h-10 items-center rounded-lg bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700"
              >
                {t('stock.add.open')}
              </Link>
            )}
            {canWrite && (
              <>
                <Button variant="secondary" onClick={() => setDialog('edit')}>
                  {t('products.edit')}
                </Button>
                {product.active ? (
                  <Button variant="secondary" onClick={() => setDialog('deactivate')}>
                    {t('products.detail.deactivate')}
                  </Button>
                ) : (
                  <Button loading={busy} onClick={() => void setActive(true)}>
                    {t('products.detail.reactivate')}
                  </Button>
                )}
              </>
            )}
          </>
        }
      />
      <Tabs
        aria-label={t('products.tabs.label')}
        items={items}
        value={tab}
        onChange={(value) =>
          setParams(value === 'overview' ? {} : { tab: value }, { replace: true })
        }
      />
      <ProductFormModal
        open={dialog === 'edit'}
        onClose={() => setDialog(null)}
        product={product}
        products={list.status === 'ready' ? list.rows : []}
      />
      <ConfirmDialog
        open={dialog === 'deactivate'}
        title={t('products.detail.deactivateTitle', { name: product.name })}
        message={t('products.detail.deactivateBody')}
        confirmLabel={t('products.detail.deactivate')}
        destructive
        loading={busy}
        onConfirm={() => void setActive(false)}
        onCancel={() => setDialog(null)}
      />
    </>
  );
}
