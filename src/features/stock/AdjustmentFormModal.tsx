import { useId, useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useReadySession } from '../../app/session-context';
import { createAdjustRequest, postManualMovement, uploadStockPhoto } from '../../data/stockWrite';
import { useStockBalances } from '../../data/useStock';
import { useProducts } from '../../data/useProducts';
import { useCompanySettings } from '../../data/useCompanySettings';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { needsApproval } from '../../lib/stocktake';
import { type LocationOption, parseLocation } from '../../lib/stockLocations';
import { selectableProducts } from '../../lib/stockProducts';
import {
  adjustmentKindsFor,
  distributorOfLocation,
  emptyAdjustment,
  stockValue,
  toManualMovement,
  type AdjustmentValues,
} from '../../lib/stock';
import { formatQuantity } from '../../lib/units';
import {
  Button,
  ConfirmDialog,
  FormField,
  Modal,
  QuantityInput,
  Select,
  Textarea,
  useToast,
} from '../../ui';
import { fieldError } from '../settings/fieldError';
import { adjustmentResolver } from './adjustmentResolver';
import { stockLocationChoices } from './locationChoices';
import { ProductSelect } from './ProductSelect';
import type { StockLocationInfo } from '../../data/useStock';

type Props = {
  open: boolean;
  onClose: () => void;
  info: StockLocationInfo;
  /** Opens with this location chosen. */
  initialLocation?: string;
};

export function AdjustmentFormModal(props: Props) {
  // Mounted only while open, so the form starts fresh every time.
  return props.open ? <FormModal {...props} /> : null;
}

const KIND_KEYS = {
  increase: 'stock.adjust.kind.increase',
  decrease: 'stock.adjust.kind.decrease',
  opening: 'stock.adjust.kind.opening',
  damage: 'stock.adjust.kind.damage',
  writeoff: 'stock.adjust.kind.writeoff',
} as const;

/** Largest photo accepted before compression. */
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

function FormModal({ onClose, info, initialLocation }: Props) {
  const session = useReadySession();
  const toast = useToast();
  const formId = useId();
  const products = useProducts(session.companyId);
  const isDistributor = session.role === 'distributor';
  // Staff see value at cost; a distributor never sees a cost.
  const showValue = session.role === 'owner' || session.role === 'manager';
  const ownId = isDistributor ? session.distributorId : null;
  const balances = useStockBalances(session.companyId, ownId);
  const settings = useCompanySettings(session.companyId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);

  const form = useForm<AdjustmentValues>({
    resolver: adjustmentResolver,
    defaultValues: { ...emptyAdjustment(), location: initialLocation ?? '' },
    mode: 'onTouched',
  });
  const {
    control,
    register,
    setError: setFieldError,
    formState: { errors, isDirty },
  } = form;
  const kind = useWatch({ control, name: 'kind' });
  const location = useWatch({ control, name: 'location' });
  const productId = useWatch({ control, name: 'productId' });

  const productList = useMemo(
    () => (products.status === 'ready' ? selectableProducts(products.rows, productId) : []),
    [products, productId],
  );
  const product = productList.find((item) => item.id === productId) ?? null;
  const options = useMemo<LocationOption[]>(
    () => stockLocationChoices(info.names, ownId),
    [info.names, ownId],
  );
  const onHand = useMemo(() => {
    if (balances.status !== 'ready' || !location || !productId) return null;
    return (
      balances.rows.find((row) => row.location === location && row.productId === productId)?.qty ??
      0
    );
  }, [balances, location, productId]);

  const allowNegative = settings.status === 'ready' && settings.doc.settings.allowNegativeStock;
  const threshold =
    settings.status === 'ready' ? settings.doc.settings.stockAdjustApprovalValue : 0;
  const quantity = useWatch({ control, name: 'quantity' });
  const value = product && quantity > 0 ? stockValue(quantity, product.cost) : 0;
  // Above the company's limit a distributor asks for approval instead of posting.
  const goesForApproval = isDistributor && needsApproval(value, threshold);

  const close = () => {
    if (isDirty && !saving) setConfirmDiscard(true);
    else onClose();
  };

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    const takesStockOut = values.kind !== 'increase' && values.kind !== 'opening';
    if (takesStockOut && !allowNegative && onHand !== null && values.quantity > onHand) {
      setFieldError('quantity', { message: 'stock.error.exceedsStock' });
      return;
    }
    setSaving(true);
    try {
      const distributorId =
        ownId ??
        distributorOfLocation(values.location, info.vehicleDistributors.get(values.location) ?? '');
      const photoPath = photo
        ? await uploadStockPhoto({
            companyId: session.companyId,
            scope: distributorId ?? 'company',
            file: photo,
          })
        : '';
      const movement = toManualMovement(values, photoPath);
      const actor = {
        uid: session.user.uid,
        email: session.user.email,
        displayName: session.user.displayName,
        role: session.role,
      };
      if (goesForApproval && distributorId) {
        await createAdjustRequest({
          companyId: session.companyId,
          actor,
          movement,
          distributorId,
          value,
        });
        toast.show(t('stock.adjust.requested'), { tone: 'success' });
      } else {
        await postManualMovement({
          companyId: session.companyId,
          actor,
          movement,
          distributorId,
        });
        toast.show(t('stock.adjust.posted'), { tone: 'success' });
      }
      onClose();
    } catch {
      setError(t('stock.adjust.error'));
    } finally {
      setSaving(false);
    }
  });

  const kindOptions = adjustmentKindsFor(session.role).map((value) => ({
    value,
    label: t(KIND_KEYS[value]),
  }));
  const locationKind = parseLocation(location)?.kind;

  return (
    <>
      <Modal
        open
        onClose={close}
        title={t('stock.adjust.title')}
        description={t('stock.adjust.description')}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form={formId} loading={saving}>
              {goesForApproval ? t('stock.adjust.requestApproval') : t('stock.adjust.post')}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 pb-2">
          <FormField label={t('stock.adjust.kind')} error={fieldError(errors.kind)} required>
            <Select {...register('kind')} options={kindOptions} />
          </FormField>
          <FormField
            label={t('stock.adjust.location')}
            error={fieldError(errors.location)}
            required
          >
            <Controller
              control={control}
              name="location"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onChange={(event) => field.onChange(event.target.value)}
                  onBlur={field.onBlur}
                  placeholder={t('stock.adjust.chooseLocation')}
                  options={options.map((option) => ({
                    value: option.value,
                    label: `${option.label} (${t(`stock.kind.${option.kind}` as const)})`,
                  }))}
                />
              )}
            />
          </FormField>
          <FormField
            label={t('stock.adjust.product')}
            error={fieldError(errors.productId)}
            required
          >
            <Controller
              control={control}
              name="productId"
              render={({ field }) => (
                <ProductSelect
                  products={productList}
                  value={field.value}
                  onChange={field.onChange}
                  invalid={Boolean(errors.productId)}
                />
              )}
            />
          </FormField>
          {product && location && (
            <p className="-mt-2 text-sm text-neutral-500">
              {onHand === null
                ? t('stock.adjust.onHandLoading')
                : t('stock.adjust.onHand', {
                    qty: formatQuantity(onHand, product.packSize, product.baseUnit),
                  })}
            </p>
          )}
          <FormField
            label={t('stock.adjust.quantity')}
            error={fieldError(errors.quantity)}
            hint={kind === 'decrease' ? t('stock.adjust.quantityHintDecrease') : undefined}
            required
          >
            <Controller
              control={control}
              name="quantity"
              render={({ field }) => (
                <QuantityInput
                  value={field.value}
                  onChange={field.onChange}
                  packSize={product?.packSize ?? 1}
                  unit={product?.baseUnit ?? 'pcs'}
                />
              )}
            />
          </FormField>
          <FormField
            label={t('stock.adjust.reason')}
            hint={t('stock.adjust.reasonHint')}
            error={fieldError(errors.reason)}
            required
          >
            <Textarea rows={3} maxLength={300} {...register('reason')} />
          </FormField>
          {showValue && product && quantity > 0 && (
            <p className="text-sm text-neutral-600">
              {t('stock.adjust.value', { value: formatLkr(value) })}
            </p>
          )}
          <FormField label={t('stock.adjust.photo')} hint={t('stock.adjust.photoHint')}>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              capture="environment"
              onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                if (file && file.size > MAX_PHOTO_BYTES) {
                  setError(t('stock.adjust.photoTooBig'));
                  event.target.value = '';
                  return;
                }
                setError(null);
                setPhoto(file);
              }}
              className="block w-full text-sm text-neutral-600 file:mr-3 file:rounded-lg file:border file:border-neutral-300 file:bg-white file:px-3 file:py-2 file:text-sm file:font-medium file:text-neutral-900"
            />
          </FormField>
          {goesForApproval && (
            <p className="text-sm text-amber-700">{t('stock.adjust.needsApproval')}</p>
          )}
          {kind === 'opening' && locationKind === 'vehicle' && (
            <p className="text-sm text-amber-700">{t('stock.adjust.openingVehicle')}</p>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </form>
      </Modal>
      <ConfirmDialog
        open={confirmDiscard}
        title={t('stock.adjust.discardTitle')}
        message={t('stock.adjust.discardBody')}
        confirmLabel={t('stock.adjust.discard')}
        destructive
        onConfirm={onClose}
        onCancel={() => setConfirmDiscard(false)}
      />
    </>
  );
}
