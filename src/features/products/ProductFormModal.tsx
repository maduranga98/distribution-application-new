import { useEffect, useId, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useReadySession } from '../../app/session-context';
import { DuplicateProductError, saveProduct, type ImageChange } from '../../data/productsWrite';
import { compressProductImage } from '../../data/productImage';
import { useCatalog } from '../../data/useProducts';
import type { CatalogItem } from '../../lib/catalog';
import { t, type MessageKey } from '../../lib/i18n';
import {
  emptyProductValues,
  findConflicts,
  toFormValues,
  toStoredFields,
  type Product,
  type ProductFormValues,
} from '../../lib/products';
import { isAcceptedImageType, MAX_IMAGE_INPUT_BYTES } from '../../lib/image';
import { BASE_UNITS, formatQuantityWithTotal } from '../../lib/units';
import {
  Button,
  ConfirmDialog,
  FormField,
  Input,
  Modal,
  MoneyInput,
  QuantityInput,
  Select,
  Switch,
  useToast,
} from '../../ui';
import { fieldError } from '../settings/fieldError';
import { CatalogSelect } from './CatalogSelect';
import { ProductImageField } from './ProductImageField';
import { productResolver } from './productResolver';

type Props = {
  open: boolean;
  onClose: () => void;
  /** The product to edit, or null to create one. */
  product: Product | null;
  /** Every product, for instant duplicate checks (the server re-checks on save). */
  products: readonly Product[];
  onSaved?: (id: string) => void;
};

export function ProductFormModal(props: Props) {
  // Mounted only while open, so the form starts fresh every time.
  return props.open ? <FormModal {...props} /> : null;
}

const EMPTY_ITEMS: readonly CatalogItem[] = [];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{title}</h3>
      <div className="grid gap-5 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function FormModal({ onClose, product, products, onSaved }: Props) {
  const session = useReadySession();
  const toast = useToast();
  const formId = useId();
  const categories = useCatalog(session.companyId, 'categories');
  const brands = useCatalog(session.companyId, 'brands');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [image, setImage] = useState<ImageChange>({ kind: 'keep' });
  const [preview, setPreview] = useState('');
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);

  const form = useForm<ProductFormValues>({
    resolver: productResolver,
    defaultValues: product ? toFormValues(product) : emptyProductValues(),
    mode: 'onTouched',
  });
  const {
    register,
    control,
    setError: setFieldError,
    formState: { errors, isDirty },
  } = form;
  const packSizeInput = useWatch({ control, name: 'packSize' });
  const baseUnit = useWatch({ control, name: 'baseUnit' });
  const reorderLevel = useWatch({ control, name: 'reorderLevel' });
  const packSize = Number.isInteger(packSizeInput) && packSizeInput >= 1 ? packSizeInput : 1;
  const dirty = isDirty || image.kind !== 'keep';

  // Release the preview's object URL when it is replaced or the form closes.
  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  const close = () => {
    if (dirty && !saving) setConfirmDiscard(true);
    else onClose();
  };

  const pickImage = async (file: File) => {
    setImageError(null);
    if (!isAcceptedImageType(file.type)) {
      setImageError(t('products.form.imageType'));
      return;
    }
    if (file.size > MAX_IMAGE_INPUT_BYTES) {
      setImageError(t('products.form.imageTooLarge'));
      return;
    }
    setImageBusy(true);
    try {
      const blob = await compressProductImage(file);
      setImage({ kind: 'replace', blob });
      setPreview(URL.createObjectURL(blob));
    } catch {
      setImageError(t('products.form.imageFailed'));
    } finally {
      setImageBusy(false);
    }
  };

  const removeImage = () => {
    setPreview('');
    setImage(product?.imagePath ? { kind: 'remove' } : { kind: 'keep' });
  };

  const shownImage = image.kind === 'remove' ? '' : preview || product?.imageUrl || '';

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    const stored = toStoredFields(values);
    const conflicts = findConflicts(
      { code: String(stored.code), barcode: String(stored.barcode) },
      products,
      product?.id ?? null,
    );
    if (conflicts.code) setFieldError('code', { message: 'products.error.codeUsed' });
    if (conflicts.barcode) setFieldError('barcode', { message: 'products.error.barcodeUsed' });
    if (conflicts.code || conflicts.barcode) return;

    setSaving(true);
    try {
      const result = await saveProduct({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        previous: product,
        values,
        image,
      });
      toast.show(
        product
          ? result.changed
            ? t('products.form.saved')
            : t('products.form.nothingChanged')
          : t('products.form.created'),
        { tone: 'success' },
      );
      onSaved?.(result.id);
      onClose();
    } catch (caught) {
      if (caught instanceof DuplicateProductError) {
        if (caught.conflicts.code) setFieldError('code', { message: 'products.error.codeUsed' });
        if (caught.conflicts.barcode) {
          setFieldError('barcode', { message: 'products.error.barcodeUsed' });
        }
      } else {
        setError(t('products.error.save'));
      }
    } finally {
      setSaving(false);
    }
  });

  const catalogItems = (state: typeof categories): readonly CatalogItem[] =>
    state.status === 'ready' ? state.rows : EMPTY_ITEMS;

  return (
    <>
      <Modal
        open
        onClose={close}
        size="lg"
        title={product ? t('products.form.editTitle') : t('products.form.createTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form={formId} loading={saving} disabled={imageBusy}>
              {product ? t('products.form.save') : t('products.form.create')}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-7 pb-2">
          <Section title={t('products.form.section.identity')}>
            <FormField
              label={t('products.form.code')}
              hint={t('products.form.codeHint')}
              error={fieldError(errors.code)}
              required
            >
              <Input autoComplete="off" className="uppercase" {...register('code')} />
            </FormField>
            <FormField label={t('products.form.name')} error={fieldError(errors.name)} required>
              <Input autoComplete="off" {...register('name')} />
            </FormField>
            <FormField
              label={t('products.form.nameSi')}
              hint={t('products.form.nameSiHint')}
              error={fieldError(errors.nameSi)}
              className="sm:col-span-2"
            >
              <Input autoComplete="off" lang="si" {...register('nameSi')} />
            </FormField>
            <FormField
              label={t('products.form.category')}
              error={fieldError(errors.categoryId)}
              required
            >
              <Controller
                control={control}
                name="categoryId"
                render={({ field }) => (
                  <CatalogSelect
                    kind="categories"
                    items={catalogItems(categories)}
                    value={field.value}
                    onChange={field.onChange}
                    optional={false}
                  />
                )}
              />
            </FormField>
            <FormField label={t('products.form.brand')} error={fieldError(errors.brandId)}>
              <Controller
                control={control}
                name="brandId"
                render={({ field }) => (
                  <CatalogSelect
                    kind="brands"
                    items={catalogItems(brands)}
                    value={field.value}
                    onChange={field.onChange}
                    optional
                  />
                )}
              />
            </FormField>
            <FormField
              label={t('products.form.barcode')}
              hint={t('products.form.barcodeHint')}
              error={fieldError(errors.barcode)}
              className="sm:col-span-2"
            >
              <Input autoComplete="off" inputMode="text" {...register('barcode')} />
            </FormField>
          </Section>

          <Section title={t('products.form.section.packing')}>
            <FormField label={t('products.form.baseUnit')} error={fieldError(errors.baseUnit)}>
              <Select
                {...register('baseUnit')}
                options={BASE_UNITS.map((unit) => ({
                  value: unit,
                  label: t(`products.unitName.${unit}` as MessageKey),
                }))}
              />
            </FormField>
            <FormField
              label={t('products.form.packSize')}
              hint={
                packSize > 1
                  ? t('products.form.packSizeHintCase', { size: packSize })
                  : t('products.form.packSizeHint')
              }
              error={fieldError(errors.packSize)}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                {...register('packSize', { valueAsNumber: true })}
              />
            </FormField>
            <FormField
              label={t('products.form.reorderLevel')}
              hint={
                reorderLevel > 0
                  ? t('products.form.reorderHint', {
                      quantity: formatQuantityWithTotal(reorderLevel, packSize, baseUnit),
                    })
                  : t('products.form.reorderHintEmpty')
              }
              error={fieldError(errors.reorderLevel)}
              className="sm:col-span-2"
            >
              <Controller
                control={control}
                name="reorderLevel"
                render={({ field }) => (
                  <QuantityInput
                    value={field.value}
                    onChange={field.onChange}
                    packSize={packSize}
                    unit={baseUnit}
                    ref={field.ref}
                  />
                )}
              />
            </FormField>
          </Section>

          <Section title={t('products.form.section.prices')}>
            <FormField
              label={t('products.form.cost')}
              hint={t('products.form.costHint')}
              error={fieldError(errors.cost)}
            >
              <Controller
                control={control}
                name="cost"
                render={({ field }) => (
                  <MoneyInput
                    value={field.value}
                    onChange={(cents) => field.onChange(cents ?? 0)}
                    onBlur={field.onBlur}
                    ref={field.ref}
                  />
                )}
              />
            </FormField>
            <FormField
              label={t('products.form.companyPrice')}
              hint={t('products.form.companyPriceHint')}
              error={fieldError(errors.companyPrice)}
            >
              <Controller
                control={control}
                name="companyPrice"
                render={({ field }) => (
                  <MoneyInput
                    value={field.value}
                    onChange={(cents) => field.onChange(cents ?? 0)}
                    onBlur={field.onBlur}
                    ref={field.ref}
                  />
                )}
              />
            </FormField>
            <FormField
              label={t('products.form.distributorPrice')}
              hint={t('products.form.distributorPriceHint')}
              error={fieldError(errors.distributorPrice)}
            >
              <Controller
                control={control}
                name="distributorPrice"
                render={({ field }) => (
                  <MoneyInput
                    value={field.value}
                    onChange={(cents) => field.onChange(cents ?? 0)}
                    onBlur={field.onBlur}
                    ref={field.ref}
                  />
                )}
              />
            </FormField>
            <FormField
              label={t('products.form.mrp')}
              hint={t('products.form.mrpHint')}
              error={fieldError(errors.mrp)}
            >
              <Controller
                control={control}
                name="mrp"
                render={({ field }) => (
                  <MoneyInput
                    value={field.value}
                    onChange={(cents) => field.onChange(cents ?? 0)}
                    onBlur={field.onBlur}
                    ref={field.ref}
                  />
                )}
              />
            </FormField>
            <div className="flex flex-col gap-1 sm:col-span-2">
              <Controller
                control={control}
                name="vatApplicable"
                render={({ field }) => (
                  <Switch
                    checked={field.value}
                    onChange={field.onChange}
                    label={t('products.form.vat')}
                  />
                )}
              />
              <p className="pl-14 text-sm text-neutral-500">{t('products.form.vatHint')}</p>
            </div>
          </Section>

          <Section title={t('products.form.section.other')}>
            <div className="sm:col-span-2">
              <ProductImageField
                src={shownImage}
                disabled={saving}
                busy={imageBusy}
                error={imageError}
                onPick={(file) => void pickImage(file)}
                onRemove={removeImage}
              />
            </div>
            <div className="flex flex-col gap-1 sm:col-span-2">
              <Controller
                control={control}
                name="active"
                render={({ field }) => (
                  <Switch
                    checked={field.value}
                    onChange={field.onChange}
                    label={t('products.form.active')}
                  />
                )}
              />
              <p className="pl-14 text-sm text-neutral-500">{t('products.form.activeHint')}</p>
            </div>
          </Section>

          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </form>
      </Modal>
      <ConfirmDialog
        open={confirmDiscard}
        title={t('products.discard.title')}
        message={t('products.discard.body')}
        confirmLabel={t('products.discard.confirm')}
        destructive
        onConfirm={onClose}
        onCancel={() => setConfirmDiscard(false)}
      />
    </>
  );
}
