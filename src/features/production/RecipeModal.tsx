import { useId, useState, type FormEvent } from 'react';
import { useReadySession } from '../../app/session-context';
import { saveRecipe } from '../../data/recipesWrite';
import { t, type MessageKey } from '../../lib/i18n';
import {
  materialQtyToText,
  materialValue,
  parseMaterialQty,
  type Material,
} from '../../lib/materials';
import { formatLkr } from '../../lib/money';
import type { Product } from '../../lib/products';
import { MAX_RECIPE_LINES, type Recipe } from '../../lib/recipes';
import { MAX_QUANTITY, unitLabel } from '../../lib/units';
import { Button, FormField, IconButton, Input, Modal, Select, useToast } from '../../ui';
import { CloseIcon } from '../../ui/icons';

type Props = {
  recipe: Recipe | null;
  recipes: readonly Recipe[];
  products: readonly Product[];
  materials: readonly Material[];
  /** The product to start a new recipe for, when the link named one. */
  initialProductId?: string;
  onClose: () => void;
};

type Line = { materialId: string; text: string };

const unitText = (material: Material) => (material.unit === 'l' ? 'L' : material.unit);

export function RecipeModal({
  recipe,
  recipes,
  products,
  materials,
  initialProductId = '',
  onClose,
}: Props) {
  const session = useReadySession();
  const toast = useToast();
  const formId = useId();
  const byId = new Map(materials.map((item) => [item.id, item]));
  const [productId, setProductId] = useState(recipe?.productId ?? initialProductId);
  const [output, setOutput] = useState(recipe ? String(recipe.outputQty) : '');
  const [lines, setLines] = useState<Line[]>(() =>
    (recipe?.lines ?? []).map((line) => ({
      materialId: line.materialId,
      text: materialQtyToText(line.qty, byId.get(line.materialId)?.unit ?? 'pcs'),
    })),
  );
  const [error, setError] = useState<MessageKey | null>(null);
  const [saving, setSaving] = useState(false);

  const product = products.find((item) => item.id === productId);
  const withRecipe = new Set(recipes.map((item) => item.productId));
  const used = new Set(lines.map((line) => line.materialId));
  const parsed = lines.map((line) => {
    const material = byId.get(line.materialId);
    return {
      materialId: line.materialId,
      qty: material ? (parseMaterialQty(line.text, material.unit) ?? 0) : 0,
    };
  });
  const cost = parsed.reduce((sum, line) => {
    const material = byId.get(line.materialId);
    return material ? sum + materialValue(line.qty, material.cost, material.unit) : sum;
  }, 0);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const outputQty = /^\d+$/.test(output.trim()) ? Number(output.trim()) : 0;
    const problem: MessageKey | null = !productId
      ? 'production.recipe.error.product'
      : outputQty < 1 || outputQty > MAX_QUANTITY
        ? 'production.recipe.error.output'
        : parsed.length === 0 || parsed.some((line) => line.qty < 1)
          ? 'production.recipe.error.lines'
          : null;
    setError(problem);
    if (problem) return;
    setSaving(true);
    try {
      await saveRecipe({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        productId,
        outputQty,
        lines: parsed,
        previous: recipe,
      });
      toast.show(t('production.recipe.saved'), { tone: 'success' });
      onClose();
    } catch {
      setError('materials.error.save');
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t(recipe ? 'production.recipe.editTitle' : 'production.recipe.createTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {t('production.recipe.save')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 pb-2">
        <FormField label={t('production.recipe.product')} required>
          <Select
            value={productId}
            disabled={recipe !== null}
            onChange={(event) => setProductId(event.target.value)}
            placeholder={t('production.recipe.error.product')}
            options={products
              .filter((item) =>
                recipe ? item.id === recipe.productId : item.active && !withRecipe.has(item.id),
              )
              .map((item) => ({ value: item.id, label: `${item.code} · ${item.name}` }))}
          />
        </FormField>
        <FormField
          label={t('production.recipe.output', {
            unit: product ? unitLabel(product.baseUnit) : unitLabel('pcs'),
          })}
          required
        >
          <Input
            inputMode="numeric"
            autoComplete="off"
            value={output}
            onChange={(event) => setOutput(event.target.value)}
          />
        </FormField>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-medium text-neutral-900">
            {t('production.recipe.materials')}
          </legend>
          {lines.map((line, index) => {
            const material = byId.get(line.materialId);
            const name = material?.name ?? line.materialId;
            return (
              <div key={line.materialId} className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <FormField
                    label={t('production.recipe.quantity', {
                      name,
                      unit: material ? unitText(material) : '',
                    })}
                  >
                    <Input
                      inputMode="decimal"
                      autoComplete="off"
                      value={line.text}
                      onChange={(event) =>
                        setLines(
                          lines.map((item, at) =>
                            at === index ? { ...item, text: event.target.value } : item,
                          ),
                        )
                      }
                    />
                  </FormField>
                </div>
                <IconButton
                  label={t('production.recipe.remove', { name })}
                  icon={<CloseIcon />}
                  onClick={() => setLines(lines.filter((_, at) => at !== index))}
                />
              </div>
            );
          })}
          {lines.length < MAX_RECIPE_LINES && (
            <Select
              aria-label={t('production.recipe.addMaterial')}
              value=""
              onChange={(event) => {
                if (event.target.value) {
                  setLines([...lines, { materialId: event.target.value, text: '' }]);
                }
              }}
              placeholder={t('production.recipe.addMaterial')}
              options={materials
                .filter((item) => item.active && !used.has(item.id))
                .map((item) => ({ value: item.id, label: `${item.code} · ${item.name}` }))}
            />
          )}
          <p className="text-sm text-neutral-500">
            {t('production.recipe.cost', { cost: formatLkr(cost) })}
          </p>
        </fieldset>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {t(error)}
          </p>
        )}
      </form>
    </Modal>
  );
}
