import { Controller, type Control, type FieldErrors } from 'react-hook-form';
import { formatLkr } from '../../lib/money';
import { formatQuantity } from '../../lib/units';
import { t } from '../../lib/i18n';
import type { LineCheck, LoadingFormValues } from '../../lib/loading';
import type { Product } from '../../lib/products';
import { Badge, FormField, IconButton, QuantityInput } from '../../ui';
import { CloseIcon } from '../../ui/icons';
import { fieldError } from '../settings/fieldError';
import { ProductSelect } from '../stock/ProductSelect';

type Props = {
  control: Control<LoadingFormValues>;
  lines: readonly { id: string; productId: string; qty: number }[];
  errors: FieldErrors<LoadingFormValues>;
  products: ReadonlyMap<string, Product>;
  /** Products still available to add (active, not already on the loading). */
  addable: readonly Product[];
  /** The live check by product id; empty when the stock cannot be read. */
  checks: ReadonlyMap<string, LineCheck>;
  /** Whether a shortage only warns (the company allows negative stock). */
  warnOnly: boolean;
  onAdd: (productId: string) => void;
  onRemove: (index: number) => void;
};

/**
 * The product lines of a loading: quantity in cases plus loose units, with the
 * warehouse's available quantity and the vehicle's current quantity beside each.
 */
export function LoadingLinesEditor({
  control,
  lines,
  errors,
  products,
  addable,
  checks,
  warnOnly,
  onAdd,
  onRemove,
}: Props) {
  const rootError = errors.lines?.root?.message ?? errors.lines?.message;

  return (
    <div className="flex flex-col gap-4">
      <div className="max-w-md">
        <ProductSelect
          products={addable}
          value=""
          onChange={(productId) => {
            if (productId !== '') onAdd(productId);
          }}
          placeholder={t('loading.lines.add')}
          invalid={Boolean(rootError)}
        />
      </div>
      {typeof rootError === 'string' && (
        <p role="alert" className="text-sm text-red-600">
          {fieldError({ type: 'custom', message: rootError })}
        </p>
      )}

      {lines.length === 0 ? (
        <p className="rounded-lg border border-dashed border-neutral-300 px-4 py-8 text-center text-sm text-neutral-500">
          {t('loading.lines.empty')}
        </p>
      ) : (
        <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
          {lines.map((line, index) => {
            const product = products.get(line.productId);
            const check = checks.get(line.productId);
            const unit = product?.baseUnit ?? 'pcs';
            const packSize = product?.packSize ?? 1;
            const price = product?.distributorPrice ?? 0;
            return (
              <li
                key={line.id}
                className="grid items-start gap-3 p-4 md:grid-cols-[minmax(0,1fr)_17rem_9rem_9rem_2.5rem]"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-neutral-900">
                    {product?.name ?? t('loading.lines.unknownProduct')}
                  </p>
                  <p className="text-sm text-neutral-500">
                    {product?.code} · {formatLkr(price)}
                    {packSize > 1 && ` · ${t('loading.lines.packOf', { count: packSize })}`}
                  </p>
                  {errors.lines?.[index]?.productId && (
                    <p role="alert" className="mt-1 text-sm text-red-600">
                      {fieldError(errors.lines[index]?.productId)}
                    </p>
                  )}
                </div>

                <FormField
                  label={t('loading.col.quantity')}
                  error={fieldError(errors.lines?.[index]?.qty)}
                >
                  <Controller
                    control={control}
                    name={`lines.${index}.qty`}
                    render={({ field }) => (
                      <QuantityInput
                        value={field.value}
                        onChange={field.onChange}
                        packSize={packSize}
                        unit={unit}
                      />
                    )}
                  />
                </FormField>

                <div className="text-sm">
                  <p className="text-neutral-500">{t('loading.lines.warehouse')}</p>
                  {!check ? (
                    <p className="text-neutral-400">—</p>
                  ) : (
                    <>
                      <p className="font-medium tabular-nums text-neutral-900">
                        {formatQuantity(check.warehouse, packSize, unit)}
                      </p>
                      {check.short > 0 && (
                        <Badge tone={warnOnly ? 'warning' : 'danger'} className="mt-1">
                          {t('loading.lines.short', {
                            qty: formatQuantity(check.short, packSize, unit),
                          })}
                        </Badge>
                      )}
                    </>
                  )}
                </div>

                <div className="text-sm">
                  <p className="text-neutral-500">{t('loading.lines.vehicle')}</p>
                  <p className="font-medium tabular-nums text-neutral-900">
                    {check ? formatQuantity(check.vehicle, packSize, unit) : '—'}
                  </p>
                  <p className="mt-1 tabular-nums text-neutral-500">{formatLkr(line.qty * price)}</p>
                </div>

                <IconButton
                  label={t('loading.lines.remove', { name: product?.name ?? '' })}
                  icon={<CloseIcon />}
                  onClick={() => onRemove(index)}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
