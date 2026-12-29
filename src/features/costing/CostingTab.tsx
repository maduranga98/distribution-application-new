import { useReadySession } from '../../app/session-context';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useCosting } from '../../data/useCostings';
import { useMaterials } from '../../data/useMaterials';
import { useRecipes } from '../../data/useRecipes';
import { t } from '../../lib/i18n';
import type { Product } from '../../lib/products';
import { EmptyState, Spinner } from '../../ui';
import { CostingForm } from './CostingForm';

export function CostingTab({ product }: { product: Product }) {
  const session = useReadySession();
  const costing = useCosting(session.companyId, product.id);
  const materials = useMaterials(session.companyId);
  const recipes = useRecipes(session.companyId);
  const company = useCompanySettings(session.companyId);

  if (
    costing.status === 'error' ||
    materials.status === 'error' ||
    recipes.status === 'error' ||
    company.status === 'error'
  ) {
    return <EmptyState title={t('costing.error.load')} />;
  }
  if (
    costing.status === 'loading' ||
    materials.status === 'loading' ||
    recipes.status === 'loading' ||
    company.status === 'loading'
  ) {
    return (
      <div className="flex justify-center py-16 text-neutral-500">
        <Spinner size="lg" />
      </div>
    );
  }
  const recipe = recipes.rows.find((item) => item.productId === product.id) ?? null;
  return (
    <CostingForm
      // A different product, or a recipe added meanwhile, starts a fresh form.
      key={`${product.id}/${recipe?.outputQty ?? 0}`}
      product={product}
      costing={costing.status === 'ready' ? costing.value : null}
      recipe={recipe}
      materials={materials.rows}
      mode={company.doc.settings.mode}
    />
  );
}
