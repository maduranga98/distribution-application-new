import { Link } from 'react-router-dom';
import type { CostBreakdown } from '../../lib/costing';
import { t } from '../../lib/i18n';
import { formatMaterialQty } from '../../lib/materials';
import { formatLkr } from '../../lib/money';
import { unitLabel, type BaseUnit } from '../../lib/units';
import { Card } from '../../ui';

type Props = { breakdown: CostBreakdown; unit: BaseUnit; productId: string };

/** The raw materials of one batch, read from the product's recipe. */
export function RecipeCard({ breakdown, unit, productId }: Props) {
  return (
    <Card
      title={t('costing.recipe.title')}
      actions={
        <Link
          to={`/production?recipe=${encodeURIComponent(productId)}`}
          className="text-sm font-medium text-accent-600 hover:text-accent-700"
        >
          {t(breakdown.outputQty === 0 ? 'costing.recipe.add' : 'costing.recipe.edit')}
        </Link>
      }
    >
      {breakdown.outputQty === 0 ? (
        <p className="text-sm text-neutral-500">{t('costing.recipe.none')}</p>
      ) : (
        <>
          <p className="mb-2 text-sm text-neutral-500">
            {t('costing.recipe.output', { count: breakdown.outputQty, unit: unitLabel(unit) })}
          </p>
          <ul className="divide-y divide-neutral-100">
            {breakdown.lines.map((line) => (
              <li key={line.materialId} className="flex justify-between gap-4 py-2 text-sm">
                <span className={line.missing ? 'text-red-600' : 'text-neutral-900'}>
                  {line.missing
                    ? t('costing.recipe.missing')
                    : `${line.name} · ${formatMaterialQty(line.qty, line.unit)}`}
                </span>
                <span className="tabular-nums text-neutral-900">{formatLkr(line.value)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
