import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useSearchParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useMaterialBalances, useMaterials } from '../../data/useMaterials';
import { useProducts } from '../../data/useProducts';
import { useProductions, useRecipes } from '../../data/useRecipes';
import { useStoreList } from '../../data/useStores';
import { formatDateTime } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import type { Production, Recipe } from '../../lib/recipes';
import { formatQuantity } from '../../lib/units';
import { Button, DataTable, PageHeader, Tabs } from '../../ui';
import { ProduceModal } from './ProduceModal';
import { RecipeModal } from './RecipeModal';

type Dialog = { kind: 'make' } | { kind: 'recipe'; recipe: Recipe | null };

/** What the company made, and the recipes that say what each product is made of. */
export function ProductionPage() {
  const session = useReadySession();
  const canWrite = useCan('masterData.write');
  const canMake = useCan('material.move');
  const products = useProducts(session.companyId);
  const materials = useMaterials(session.companyId);
  const balances = useMaterialBalances(session.companyId);
  const recipes = useRecipes(session.companyId);
  const productions = useProductions(session.companyId);
  const stores = useStoreList(session.companyId);
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const tab = params.get('tab') === 'recipes' || params.has('recipe') ? 'recipes' : 'made';

  const productList = useMemo(() => (products.status === 'ready' ? products.rows : []), [products]);
  const materialList = useMemo(
    () => (materials.status === 'ready' ? materials.rows : []),
    [materials],
  );
  const recipeList = recipes.status === 'ready' ? recipes.rows : [];
  const storeList = useMemo(() => (stores.status === 'ready' ? stores.rows : []), [stores]);
  const productById = useMemo(
    () => new Map(productList.map((item) => [item.id, item])),
    [productList],
  );

  const madeColumns = useMemo<ColumnDef<Production>[]>(() => {
    const storeName = new Map(storeList.map((store) => [store.id, store.name]));
    return [
      {
        id: 'when',
        header: t('production.col.when'),
        accessorFn: (row) => row.createdAt?.getTime() ?? 0,
        cell: ({ row }) => (row.original.createdAt ? formatDateTime(row.original.createdAt) : '—'),
        enableGlobalFilter: false,
      },
      {
        id: 'product',
        header: t('production.col.product'),
        accessorFn: (row) => productById.get(row.productId)?.name ?? row.productId,
      },
      {
        id: 'quantity',
        header: t('production.col.quantity'),
        accessorFn: (row) => row.qty,
        cell: ({ row }) => {
          const product = productById.get(row.original.productId);
          return formatQuantity(
            row.original.qty,
            product?.packSize ?? 1,
            product?.baseUnit ?? 'pcs',
          );
        },
        enableGlobalFilter: false,
        meta: { align: 'right' },
      },
      {
        id: 'cost',
        header: t('production.col.cost'),
        accessorFn: (row) => row.materialCost,
        cell: ({ row }) => formatLkr(row.original.materialCost),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.materialCost) },
      },
      {
        id: 'unitCost',
        header: t('production.col.unitCost'),
        accessorFn: (row) => Math.round(row.materialCost / Math.max(1, row.qty)),
        cell: ({ row }) =>
          formatLkr(Math.round(row.original.materialCost / Math.max(1, row.original.qty))),
        enableGlobalFilter: false,
        meta: { align: 'right' },
      },
      {
        id: 'store',
        header: t('production.col.store'),
        accessorFn: (row) => storeName.get(row.storeId) ?? row.storeId,
      },
      { id: 'note', header: t('production.col.note'), accessorFn: (row) => row.note },
      { id: 'by', header: t('production.col.by'), accessorFn: (row) => row.createdByName },
    ];
  }, [productById, storeList]);

  const recipeColumns = useMemo<ColumnDef<Recipe>[]>(() => {
    const materialName = new Map(materialList.map((item) => [item.id, item.name]));
    return [
      {
        id: 'product',
        header: t('production.col.product'),
        accessorFn: (row) => productById.get(row.productId)?.name ?? row.productId,
      },
      {
        id: 'batch',
        header: t('production.col.batch'),
        accessorFn: (row) => row.outputQty,
        cell: ({ row }) => {
          const product = productById.get(row.original.productId);
          return formatQuantity(
            row.original.outputQty,
            product?.packSize ?? 1,
            product?.baseUnit ?? 'pcs',
          );
        },
        enableGlobalFilter: false,
      },
      {
        id: 'materials',
        header: t('production.col.materials'),
        accessorFn: (row) =>
          row.lines.map((line) => materialName.get(line.materialId) ?? line.materialId).join(', '),
      },
    ];
  }, [productById, materialList]);

  // /production?recipe={productId} opens that product's recipe, new or saved.
  const linked = params.get('recipe') ?? '';
  const linkedReady =
    canWrite && linked !== '' && recipes.status === 'ready' && productById.has(linked);
  const open: Dialog | null = linkedReady
    ? { kind: 'recipe', recipe: recipeList.find((item) => item.productId === linked) ?? null }
    : dialog;
  const close = () => {
    setDialog(null);
    if (linked) setParams({ tab: 'recipes' }, { replace: true });
  };

  const newRecipe = canWrite ? (
    <Button variant="secondary" onClick={() => setDialog({ kind: 'recipe', recipe: null })}>
      {t('production.recipes.new')}
    </Button>
  ) : undefined;

  return (
    <>
      <PageHeader
        title={t('production.title')}
        description={t('production.description')}
        actions={
          <>
            {newRecipe}
            {canMake && (
              <Button
                onClick={() => setDialog({ kind: 'make' })}
                disabled={recipeList.length === 0}
              >
                {t('production.record')}
              </Button>
            )}
          </>
        }
      />
      <Tabs
        aria-label={t('production.title')}
        value={tab}
        onChange={(value) =>
          setParams(value === 'recipes' ? { tab: value } : {}, { replace: true })
        }
        items={[
          {
            value: 'made',
            label: t('production.tab.made'),
            content: (
              <DataTable
                columns={madeColumns}
                data={productions.status === 'ready' ? productions.rows : []}
                loading={productions.status === 'loading'}
                error={productions.status === 'error' ? productions.message : undefined}
                emptyTitle={t('production.made.empty')}
                exportFileName="production"
                getRowId={(row) => row.id}
              />
            ),
          },
          {
            value: 'recipes',
            label: t('production.tab.recipes'),
            content: (
              <DataTable
                columns={recipeColumns}
                data={recipeList}
                loading={recipes.status === 'loading'}
                error={recipes.status === 'error' ? recipes.message : undefined}
                emptyTitle={t('production.recipes.empty')}
                emptyDescription={t('production.recipes.emptyBody')}
                emptyAction={newRecipe}
                exportFileName="recipes"
                getRowId={(row) => row.id}
                onRowClick={
                  canWrite ? (row) => setDialog({ kind: 'recipe', recipe: row }) : undefined
                }
              />
            ),
          },
        ]}
      />
      {open?.kind === 'recipe' && (
        <RecipeModal
          recipe={open.recipe}
          initialProductId={linkedReady ? linked : ''}
          recipes={recipeList}
          products={productList}
          materials={materialList}
          onClose={close}
        />
      )}
      {open?.kind === 'make' && (
        <ProduceModal
          recipes={recipeList}
          products={productList}
          materials={materialList}
          balances={balances.status === 'ready' ? balances.rows : []}
          stores={storeList}
          onClose={close}
        />
      )}
    </>
  );
}
