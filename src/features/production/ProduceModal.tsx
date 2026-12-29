import { useId, useState, type FormEvent } from 'react';
import { recordProduction } from '../../data/materialsApi';
import { t, type MessageKey } from '../../lib/i18n';
import { formatMaterialQty, type Material, type MaterialBalance } from '../../lib/materials';
import type { Product } from '../../lib/products';
import { requirements, type Recipe } from '../../lib/recipes';
import type { Store } from '../../lib/stores';
import { Button, FormField, Input, Modal, QuantityInput, Select, useToast } from '../../ui';

type Props = {
  recipes: readonly Recipe[];
  products: readonly Product[];
  materials: readonly Material[];
  balances: readonly MaterialBalance[];
  stores: readonly Store[];
  onClose: () => void;
};

export function ProduceModal({ recipes, products, materials, balances, stores, onClose }: Props) {
  const toast = useToast();
  const formId = useId();
  // One id per opened form: a lost reply followed by Save again records it once.
  const [requestId] = useState(() => crypto.randomUUID());
  const active = stores.filter((store) => store.active);
  const [storeId, setStoreId] = useState(
    () => (active.find((store) => store.isDefault) ?? active[0])?.id ?? '',
  );
  const [productId, setProductId] = useState('');
  const [qty, setQty] = useState(0);
  const [note, setNote] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const [saving, setSaving] = useState(false);

  const recipe = recipes.find((item) => item.productId === productId);
  const product = products.find((item) => item.id === productId);
  const byId = new Map(materials.map((item) => [item.id, item]));
  const onHand = new Map(
    balances.filter((row) => row.storeId === storeId).map((row) => [row.materialId, row.qty]),
  );
  const needed = recipe ? requirements(recipe, qty, onHand) : [];
  const short = needed.some((line) => line.short);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const problem: MessageKey | null = !recipe
      ? 'production.recipe.error.product'
      : qty < 1
        ? 'production.make.error.quantity'
        : short
          ? 'production.make.short'
          : null;
    setError(problem);
    if (problem) return;
    setSaving(true);
    try {
      await recordProduction({ requestId, productId, storeId, qty, note: note.trim() });
      toast.show(t('production.make.saved'), { tone: 'success' });
      onClose();
    } catch (caught) {
      const code = (caught as { code?: string }).code;
      setError(
        code === 'functions/failed-precondition' ? 'production.make.short' : 'materials.error.save',
      );
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('production.make.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {t('production.make.save')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 pb-2">
        <FormField label={t('production.make.product')} required>
          <Select
            value={productId}
            onChange={(event) => {
              setProductId(event.target.value);
              setQty(0);
            }}
            placeholder={t('production.make.choose')}
            options={products
              .filter((item) => item.active && recipes.some((r) => r.productId === item.id))
              .map((item) => ({ value: item.id, label: `${item.code} · ${item.name}` }))}
          />
        </FormField>
        <FormField label={t('production.make.quantity')} required>
          <QuantityInput
            key={productId}
            value={qty}
            onChange={setQty}
            packSize={product?.packSize ?? 1}
            unit={product?.baseUnit ?? 'pcs'}
          />
        </FormField>
        <FormField label={t('production.make.store')} required>
          <Select
            value={storeId}
            onChange={(event) => setStoreId(event.target.value)}
            options={active.map((store) => ({ value: store.id, label: store.name }))}
          />
        </FormField>
        {needed.length > 0 && (
          <div>
            <p className="mb-2 text-sm font-medium text-neutral-900">{t('production.make.uses')}</p>
            <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
              {needed.map((line) => {
                const material = byId.get(line.materialId);
                const unit = material?.unit ?? 'pcs';
                return (
                  <li
                    key={line.materialId}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                  >
                    <span className="min-w-0 truncate">{material?.name ?? line.materialId}</span>
                    <span
                      className={`tabular-nums ${line.short ? 'font-medium text-red-600' : 'text-neutral-600'}`}
                    >
                      {t('production.make.line', {
                        qty: formatMaterialQty(line.qty, unit),
                        onHand: formatMaterialQty(line.onHand, unit),
                      })}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        <FormField label={t('production.make.note')}>
          <Input maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />
        </FormField>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {t(error)}
          </p>
        )}
      </form>
    </Modal>
  );
}
