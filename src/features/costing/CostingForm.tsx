import { useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useReadySession } from '../../app/session-context';
import { saveCosting } from '../../data/costingWrite';
import { saveProduct } from '../../data/productsWrite';
import type { CompanyMode } from '../../lib/access';
import {
  computeCosting,
  sellingPriceField,
  toCostingValues,
  type Costing,
  type CostingRecipe,
  type CostingValues,
} from '../../lib/costing';
import { t } from '../../lib/i18n';
import type { Material } from '../../lib/materials';
import { formatLkr } from '../../lib/money';
import { formatBasisPoints, parsePercentToBasisPoints } from '../../lib/pricing';
import { toFormValues, type Product } from '../../lib/products';
import { unitLabel } from '../../lib/units';
import { Button, Card, ConfirmDialog, FormField, useToast } from '../../ui';
import { fieldError } from '../settings/fieldError';
import { costingResolver } from './costingResolver';
import { CostSummary } from './CostSummary';
import { ExtraLines } from './ExtraLines';
import { NumberField } from './NumberField';
import { RecipeCard } from './RecipeCard';

type Props = {
  product: Product;
  costing: Costing | null;
  recipe: CostingRecipe | null;
  materials: readonly Material[];
  mode: CompanyMode;
};

type Apply = 'price' | 'cost';

const parseWhole = (text: string) => (/^\d{1,10}$/.test(text.trim()) ? Number(text) : null);

export function CostingForm({ product, costing, recipe, materials, mode }: Props) {
  const session = useReadySession();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [apply, setApply] = useState<Apply | null>(null);
  const form = useForm<CostingValues>({
    resolver: costingResolver,
    defaultValues: toCostingValues(costing, recipe?.outputQty),
    mode: 'onTouched',
  });
  const { control, formState, handleSubmit, reset } = form;
  const watched = useWatch({ control }) as CostingValues;
  const byId = useMemo(() => new Map(materials.map((item) => [item.id, item])), [materials]);
  const breakdown = computeCosting(watched, recipe, byId);

  const priceField = sellingPriceField(mode);
  const currentPrice = product[priceField];
  const actor = {
    uid: session.user.uid,
    email: session.user.email,
    displayName: session.user.displayName,
    role: session.role,
  };
  // Prices are only taken from a saved, complete costing.
  const usable = costing !== null && !formState.isDirty && breakdown.complete && breakdown.unit > 0;
  const aboveMrp = breakdown.suggestedPrice > product.mrp;

  const submit = handleSubmit(async (values) => {
    setSaving(true);
    try {
      await saveCosting({
        companyId: session.companyId,
        actor,
        productId: product.id,
        previous: costing,
        values,
      });
      reset(values);
      toast.show(t('costing.saved'), { tone: 'success' });
    } catch {
      toast.show(t('costing.error.save'), { tone: 'error' });
    } finally {
      setSaving(false);
    }
  });

  const confirmApply = async () => {
    setSaving(true);
    try {
      const values = toFormValues(product);
      await saveProduct({
        companyId: session.companyId,
        actor,
        previous: product,
        values:
          apply === 'cost'
            ? { ...values, cost: breakdown.unit }
            : { ...values, [priceField]: breakdown.suggestedPrice },
        image: { kind: 'keep' },
      });
      toast.show(t(apply === 'cost' ? 'costing.apply.costDone' : 'costing.apply.priceDone'), {
        tone: 'success',
      });
    } catch {
      toast.show(t('products.error.save'), { tone: 'error' });
    } finally {
      setSaving(false);
      setApply(null);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="grid items-start gap-6 lg:grid-cols-3">
      <div className="flex flex-col gap-6 lg:col-span-2">
        <RecipeCard breakdown={breakdown} unit={product.baseUnit} productId={product.id} />
        <ExtraLines control={control} />
        <Card title={t('costing.batch.title')}>
          <div className="grid gap-5 sm:grid-cols-3">
            <Controller
              control={control}
              name="extrasQty"
              render={({ field, fieldState }) => (
                <FormField
                  label={t('costing.batch.extrasQty', { unit: unitLabel(product.baseUnit) })}
                  hint={t('costing.batch.extrasQtyHint')}
                  error={fieldError(fieldState.error)}
                >
                  <NumberField
                    value={field.value}
                    parse={parseWhole}
                    format={String}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                  />
                </FormField>
              )}
            />
            <Controller
              control={control}
              name="wastageBp"
              render={({ field, fieldState }) => (
                <FormField
                  label={t('costing.batch.wastage')}
                  hint={t('costing.batch.wastageHint')}
                  error={fieldError(fieldState.error)}
                >
                  <NumberField
                    value={field.value}
                    parse={(text) => (text.trim() === '' ? 0 : parsePercentToBasisPoints(text))}
                    format={formatBasisPoints}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                  />
                </FormField>
              )}
            />
            <Controller
              control={control}
              name="markupBp"
              render={({ field, fieldState }) => (
                <FormField
                  label={t('costing.batch.markup')}
                  hint={t('costing.batch.markupHint')}
                  error={fieldError(fieldState.error)}
                >
                  <NumberField
                    value={field.value}
                    parse={(text) => (text.trim() === '' ? 0 : parsePercentToBasisPoints(text))}
                    format={formatBasisPoints}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                  />
                </FormField>
              )}
            />
          </div>
        </Card>
        <div>
          <Button type="submit" loading={saving && apply === null}>
            {t('costing.save')}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <CostSummary breakdown={breakdown} currentPrice={currentPrice} />
        {!breakdown.complete && (
          <p role="alert" className="text-sm text-red-600">
            {t('costing.incomplete')}
          </p>
        )}
        <Button
          disabled={!usable || aboveMrp || breakdown.suggestedPrice === currentPrice}
          onClick={() => setApply('price')}
        >
          {t('costing.apply.price')}
        </Button>
        <Button
          variant="secondary"
          disabled={!usable || breakdown.unit === product.cost}
          onClick={() => setApply('cost')}
        >
          {t('costing.apply.cost')}
        </Button>
        <p className="text-sm text-neutral-500">
          {usable && aboveMrp ? t('costing.apply.aboveMrp') : t('costing.apply.hint')}
        </p>
      </div>

      <ConfirmDialog
        open={apply !== null}
        title={t(apply === 'cost' ? 'costing.apply.costTitle' : 'costing.apply.priceTitle')}
        message={t('costing.apply.body', {
          name: product.name,
          from: formatLkr(apply === 'cost' ? product.cost : currentPrice),
          to: formatLkr(apply === 'cost' ? breakdown.unit : breakdown.suggestedPrice),
        })}
        confirmLabel={t('costing.apply.confirm')}
        loading={saving}
        onConfirm={() => void confirmApply()}
        onCancel={() => setApply(null)}
      />
    </form>
  );
}
