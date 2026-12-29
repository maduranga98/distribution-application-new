import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { useReadySession } from '../../app/session-context';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useCostings } from '../../data/useCostings';
import { useMaterials } from '../../data/useMaterials';
import { useProducts } from '../../data/useProducts';
import { useRecipes } from '../../data/useRecipes';
import { computeCosting, marginBp, sellingPriceField } from '../../lib/costing';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { formatBasisPoints } from '../../lib/pricing';
import { sortProducts } from '../../lib/products';
import { DataTable, PageHeader, Select } from '../../ui';

type Row = {
  id: string;
  code: string;
  name: string;
  /** Null until the product has a complete costing. */
  unitCost: number | null;
  suggested: number | null;
  price: number;
  margin: number | null;
};

type Filter = 'all' | 'costed' | 'uncosted' | 'loss';

function moneyColumn(
  id: string,
  header: string,
  read: (row: Row) => number | null,
): ColumnDef<Row> {
  return {
    id,
    header,
    accessorFn: (row) => read(row) ?? -1,
    cell: ({ row }) => {
      const value = read(row.original);
      return value === null ? '—' : formatLkr(value);
    },
    enableGlobalFilter: false,
    meta: {
      align: 'right',
      exportValue: (row) => {
        const value = read(row);
        return value === null ? '' : centsToDecimal(value);
      },
    },
  };
}

const COLUMNS: ColumnDef<Row>[] = [
  { id: 'code', header: t('products.col.code'), accessorFn: (row) => row.code },
  { id: 'name', header: t('products.col.name'), accessorFn: (row) => row.name },
  moneyColumn('unitCost', t('costing.col.unitCost'), (row) => row.unitCost),
  moneyColumn('price', t('costing.col.price'), (row) => row.price),
  {
    id: 'margin',
    header: t('costing.col.margin'),
    accessorFn: (row) => row.margin ?? Number.MIN_SAFE_INTEGER,
    cell: ({ row }) => {
      const { margin } = row.original;
      if (margin === null) return '—';
      return (
        <span className={margin < 0 ? 'text-red-600' : undefined}>
          {formatBasisPoints(margin)}%
        </span>
      );
    },
    enableGlobalFilter: false,
    meta: {
      align: 'right',
      exportValue: (row) => (row.margin === null ? '' : formatBasisPoints(row.margin)),
    },
  },
  moneyColumn('suggested', t('costing.col.suggested'), (row) => row.suggested),
];

export function CostingPage() {
  const session = useReadySession();
  const navigate = useNavigate();
  const products = useProducts(session.companyId);
  const costings = useCostings(session.companyId);
  const materials = useMaterials(session.companyId);
  const recipes = useRecipes(session.companyId);
  const company = useCompanySettings(session.companyId);
  const [filter, setFilter] = useState<Filter>('all');

  const states = [products, costings, materials, recipes, company];
  const loading = states.some((state) => state.status === 'loading');
  const failed = states.some((state) => state.status === 'error');

  const rows = useMemo<Row[]>(() => {
    if (
      products.status !== 'ready' ||
      costings.status !== 'ready' ||
      materials.status !== 'ready' ||
      recipes.status !== 'ready' ||
      company.status !== 'ready'
    ) {
      return [];
    }
    const materialById = new Map(materials.rows.map((item) => [item.id, item]));
    const costingById = new Map(costings.rows.map((item) => [item.id, item]));
    const recipeById = new Map(recipes.rows.map((item) => [item.productId, item]));
    const priceField = sellingPriceField(company.doc.settings.mode);
    return sortProducts(products.rows)
      .filter((product) => product.active)
      .map((product) => {
        const costing = costingById.get(product.id);
        const recipe = recipeById.get(product.id) ?? null;
        const result = costing ? computeCosting(costing, recipe, materialById) : null;
        const unitCost = result?.complete ? result.unit : null;
        const price = product[priceField];
        return {
          id: product.id,
          code: product.code,
          name: product.name,
          unitCost,
          suggested: result?.complete ? result.suggestedPrice : null,
          price,
          margin: unitCost === null ? null : marginBp(price, unitCost),
        };
      });
  }, [products, costings, materials, recipes, company]);

  const shown = rows.filter((row) => {
    if (filter === 'costed') return row.unitCost !== null;
    if (filter === 'uncosted') return row.unitCost === null;
    if (filter === 'loss') return row.margin !== null && row.margin < 0;
    return true;
  });

  return (
    <>
      <PageHeader title={t('costing.title')} description={t('costing.description')} />
      <DataTable
        columns={COLUMNS}
        data={shown}
        loading={loading}
        error={failed ? t('costing.error.load') : undefined}
        emptyTitle={t('costing.empty.title')}
        emptyDescription={t('costing.empty.body')}
        exportFileName="costing"
        getRowId={(row) => row.id}
        onRowClick={(row) => void navigate(`/products/${row.id}?tab=costing`)}
        toolbar={
          <Select
            aria-label={t('costing.filter.label')}
            value={filter}
            onChange={(event) => setFilter(event.target.value as Filter)}
            options={(['all', 'costed', 'uncosted', 'loss'] as const).map((value) => ({
              value,
              label: t(`costing.filter.${value}`),
            }))}
            className="w-48"
          />
        }
      />
    </>
  );
}
