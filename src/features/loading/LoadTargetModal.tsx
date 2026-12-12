import { useMemo, useState } from 'react';
import { formatQuantity } from '../../lib/units';
import { t } from '../../lib/i18n';
import { loadToTarget, type QtyLine } from '../../lib/loading';
import type { Product } from '../../lib/products';
import { Button, IconButton, Modal, QuantityInput } from '../../ui';
import { CloseIcon } from '../../ui/icons';
import { ProductSelect } from '../stock/ProductSelect';

type Props = {
  open: boolean;
  onClose: () => void;
  products: ReadonlyMap<string, Product>;
  /** Active products to offer. */
  selectable: readonly Product[];
  /** What the vehicle holds now, by product. */
  onVehicle: ReadonlyMap<string, number>;
  /** Called with the lines to load: each target minus what is on the vehicle, never below zero. */
  onApply: (lines: QtyLine[]) => void;
};

/** 'Load to target': enter the quantity each product should be at on the vehicle. */
export function LoadTargetModal(props: Props) {
  return props.open ? <TargetForm {...props} /> : null;
}

function TargetForm({ onClose, products, selectable, onVehicle, onApply }: Props) {
  const [targets, setTargets] = useState<QtyLine[]>([]);
  const addable = useMemo(() => {
    const used = new Set(targets.map((target) => target.productId));
    return selectable.filter((product) => !used.has(product.id));
  }, [selectable, targets]);
  const result = useMemo(() => loadToTarget(targets, onVehicle), [targets, onVehicle]);
  const toLoad = new Map(result.map((line) => [line.productId, line.qty]));

  const setQty = (productId: string, qty: number) =>
    setTargets((current) =>
      current.map((target) => (target.productId === productId ? { ...target, qty } : target)),
    );

  return (
    <Modal
      open
      onClose={onClose}
      title={t('loading.target.title')}
      description={t('loading.target.body')}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={result.length === 0}
            onClick={() => {
              onApply(result);
              onClose();
            }}
          >
            {t('loading.target.apply', { count: result.length })}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="max-w-md">
          <ProductSelect
            products={addable}
            value=""
            onChange={(productId) => {
              const product = products.get(productId);
              if (product) {
                setTargets((current) => [
                  ...current,
                  { productId, qty: Math.max(product.packSize, 1) },
                ]);
              }
            }}
            placeholder={t('loading.target.add')}
          />
        </div>
        {targets.length === 0 ? (
          <p className="rounded-lg border border-dashed border-neutral-300 px-4 py-6 text-center text-sm text-neutral-500">
            {t('loading.target.empty')}
          </p>
        ) : (
          <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
            {targets.map((target) => {
              const product = products.get(target.productId);
              const packSize = product?.packSize ?? 1;
              const unit = product?.baseUnit ?? 'pcs';
              const held = Math.max(0, onVehicle.get(target.productId) ?? 0);
              return (
                <li
                  key={target.productId}
                  className="grid items-center gap-3 p-3 md:grid-cols-[minmax(0,1fr)_16rem_9rem_9rem_2.5rem]"
                >
                  <p className="truncate text-sm font-medium text-neutral-900">
                    {product?.name ?? t('loading.lines.unknownProduct')}
                  </p>
                  <QuantityInput
                    value={target.qty}
                    onChange={(qty) => setQty(target.productId, qty)}
                    packSize={packSize}
                    unit={unit}
                  />
                  <p className="text-sm tabular-nums text-neutral-500">
                    {t('loading.target.onVehicle', { qty: formatQuantity(held, packSize, unit) })}
                  </p>
                  <p className="text-sm font-medium tabular-nums text-neutral-900">
                    {t('loading.target.toLoad', {
                      qty: formatQuantity(toLoad.get(target.productId) ?? 0, packSize, unit),
                    })}
                  </p>
                  <IconButton
                    label={t('loading.lines.remove', { name: product?.name ?? '' })}
                    icon={<CloseIcon />}
                    onClick={() =>
                      setTargets((current) =>
                        current.filter((entry) => entry.productId !== target.productId),
                      )
                    }
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}
