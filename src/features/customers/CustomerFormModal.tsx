import { useEffect, useId, useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import {
  DuplicateCodeError,
  DeactivationBlockedError,
  type SaveResult,
} from '../../data/customersWrite';
import { CUSTOMER_TYPES, mapsUrlFromText, type CustomerFormValues } from '../../lib/customers';
import { t } from '../../lib/i18n';
import {
  Button,
  ConfirmDialog,
  FormField,
  Input,
  Modal,
  MoneyInput,
  Select,
  Switch,
  Textarea,
  useToast,
  type SelectOption,
} from '../../ui';
import { fieldError } from '../settings/fieldError';
import { customerResolver } from './customerResolver';
import type { CustomerLookups } from './useCustomerLookups';

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  submitLabel: string;
  /** The values the form starts with: a new shop, a stored customer or a rep's draft. */
  initialValues: CustomerFormValues;
  /** The distributor the shop belongs to; routes and reps are limited to it. */
  distributorId: string;
  lookups: CustomerLookups;
  /** Saves the validated values. Called by the form; a DuplicateCodeError marks the code field. */
  onSubmit: (values: CustomerFormValues) => Promise<SaveResult | { id: string }>;
  /** Show every problem straight away (for a rep's draft that may be incomplete). */
  validateOnOpen?: boolean;
  /** The saved message; defaults to "Customer saved". */
  savedMessage?: string;
  onSaved?: (id: string) => void;
};

export function CustomerFormModal(props: Props) {
  // Mounted only while open, so the form starts fresh every time.
  return props.open ? <FormModal {...props} /> : null;
}

function withCurrent(options: SelectOption[], current: string, label: string): SelectOption[] {
  return current === '' || options.some((option) => option.value === current)
    ? options
    : [...options, { value: current, label }];
}

function FormModal({
  onClose,
  title,
  submitLabel,
  initialValues,
  distributorId,
  lookups,
  onSubmit,
  validateOnOpen = false,
  savedMessage,
  onSaved,
}: Props) {
  const toast = useToast();
  const formId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const form = useForm<CustomerFormValues>({
    resolver: customerResolver,
    defaultValues: initialValues,
    mode: 'onTouched',
  });
  const {
    register,
    control,
    setError: setFieldError,
    formState: { errors, isDirty },
  } = form;

  // A rep's draft can be incomplete: mark what is missing as soon as it opens.
  const { trigger } = form;
  useEffect(() => {
    if (validateOnOpen) void trigger();
  }, [validateOnOpen, trigger]);

  const [latitude, longitude] = useWatch({ control, name: ['latitude', 'longitude'] });
  const mapUrl = mapsUrlFromText(latitude, longitude);

  const routeOptions = useMemo(
    () =>
      withCurrent(
        lookups.routes
          .filter((route) => route.distributorId === distributorId && route.active)
          .map((route) => ({ value: route.id, label: `${route.name} (${route.code})` })),
        initialValues.routeId,
        lookups.routeNames.get(initialValues.routeId) ?? initialValues.routeId,
      ),
    [lookups.routes, lookups.routeNames, distributorId, initialValues.routeId],
  );
  const repOptions = useMemo(
    () =>
      withCurrent(
        lookups.reps
          .filter((rep) => rep.distributorId === distributorId)
          .map((rep) => ({ value: rep.uid, label: `${rep.displayName} (${rep.repCode})` })),
        initialValues.repId,
        lookups.repNames.get(initialValues.repId) ?? initialValues.repId,
      ),
    [lookups.reps, lookups.repNames, distributorId, initialValues.repId],
  );
  const priceListOptions = useMemo(
    () =>
      withCurrent(
        lookups.priceLists.map((list) => ({ value: list.id, label: list.name })),
        initialValues.priceListId,
        lookups.priceListNames.get(initialValues.priceListId) ?? initialValues.priceListId,
      ),
    [lookups.priceLists, lookups.priceListNames, initialValues.priceListId],
  );

  const close = () => {
    if (isDirty && !saving) setConfirmDiscard(true);
    else onClose();
  };

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    setSaving(true);
    try {
      const result = await onSubmit(values);
      const changed = 'changed' in result ? result.changed : true;
      toast.show(
        changed ? (savedMessage ?? t('customers.form.saved')) : t('customers.form.nothingChanged'),
        { tone: 'success' },
      );
      onSaved?.(result.id);
      onClose();
    } catch (caught) {
      if (caught instanceof DuplicateCodeError) {
        setFieldError('code', { message: 'customers.error.codeUsed' });
      } else if (caught instanceof DeactivationBlockedError) {
        setError(t('customers.deactivate.blocked'));
      } else {
        setError(t('customers.error.save'));
      }
    } finally {
      setSaving(false);
    }
  });

  return (
    <>
      <Modal
        open
        onClose={close}
        size="lg"
        title={title}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form={formId} loading={saving}>
              {submitLabel}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-6 pb-2">
          <fieldset className="grid gap-5 sm:grid-cols-2">
            <legend className="mb-3 text-sm font-semibold text-neutral-900">
              {t('customers.form.section.shop')}
            </legend>
            <FormField
              label={t('customers.form.code')}
              hint={t('customers.form.codeHint')}
              error={fieldError(errors.code)}
              required
            >
              <Input autoComplete="off" className="uppercase" {...register('code')} />
            </FormField>
            <FormField label={t('customers.form.name')} error={fieldError(errors.name)} required>
              <Input autoComplete="off" {...register('name')} />
            </FormField>
            <FormField label={t('customers.form.ownerName')} error={fieldError(errors.ownerName)}>
              <Input autoComplete="off" {...register('ownerName')} />
            </FormField>
            <FormField label={t('customers.form.type')} error={fieldError(errors.customerType)}>
              <Select
                options={CUSTOMER_TYPES.map((type) => ({
                  value: type,
                  label: t(`customers.type.${type}`),
                }))}
                {...register('customerType')}
              />
            </FormField>
          </fieldset>

          <fieldset className="grid gap-5 sm:grid-cols-2">
            <legend className="mb-3 text-sm font-semibold text-neutral-900">
              {t('customers.form.section.contact')}
            </legend>
            <FormField
              label={t('customers.form.phone')}
              hint={t('customers.form.phoneHint')}
              error={fieldError(errors.phone)}
              required
            >
              <Input type="tel" inputMode="tel" placeholder="07XXXXXXXX" {...register('phone')} />
            </FormField>
            <FormField label={t('customers.form.phone2')} error={fieldError(errors.phone2)}>
              <Input type="tel" inputMode="tel" placeholder="07XXXXXXXX" {...register('phone2')} />
            </FormField>
            <FormField
              label={t('customers.form.address')}
              error={fieldError(errors.address)}
              className="sm:col-span-2"
            >
              <Input autoComplete="off" {...register('address')} />
            </FormField>
            <FormField label={t('customers.form.area')} error={fieldError(errors.area)}>
              <Input autoComplete="off" {...register('area')} />
            </FormField>
          </fieldset>

          <fieldset className="grid gap-5 sm:grid-cols-2">
            <legend className="mb-3 text-sm font-semibold text-neutral-900">
              {t('customers.form.section.location')}
            </legend>
            <FormField
              label={t('customers.form.latitude')}
              hint={t('customers.form.latitudeHint')}
              error={fieldError(errors.latitude)}
            >
              <Input inputMode="decimal" placeholder="6.9271" {...register('latitude')} />
            </FormField>
            <FormField
              label={t('customers.form.longitude')}
              hint={t('customers.form.longitudeHint')}
              error={fieldError(errors.longitude)}
            >
              <Input inputMode="decimal" placeholder="79.8612" {...register('longitude')} />
            </FormField>
            <p className="text-sm sm:col-span-2">
              {mapUrl ? (
                <a
                  href={mapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-accent-700 hover:underline"
                >
                  {t('customers.map.open')}
                </a>
              ) : (
                <span className="text-neutral-500">{t('customers.map.enterBoth')}</span>
              )}
            </p>
          </fieldset>

          <fieldset className="grid gap-5 sm:grid-cols-2">
            <legend className="mb-3 text-sm font-semibold text-neutral-900">
              {t('customers.form.section.sales')}
            </legend>
            <FormField label={t('customers.form.route')} error={fieldError(errors.routeId)}>
              <Select
                placeholder={t('customers.form.none')}
                options={routeOptions}
                {...register('routeId')}
              />
            </FormField>
            <FormField label={t('customers.form.rep')} error={fieldError(errors.repId)}>
              <Select
                placeholder={t('customers.form.none')}
                options={repOptions}
                {...register('repId')}
              />
            </FormField>
            <FormField
              label={t('customers.form.priceList')}
              hint={t('customers.form.priceListHint')}
              error={fieldError(errors.priceListId)}
            >
              <Select
                placeholder={t('customers.form.none')}
                options={priceListOptions}
                {...register('priceListId')}
              />
            </FormField>
            <FormField
              label={t('customers.form.creditLimit')}
              hint={t('customers.form.creditLimitHint')}
              error={fieldError(errors.creditLimit)}
            >
              <Controller
                control={control}
                name="creditLimit"
                render={({ field }) => (
                  <MoneyInput
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    ref={field.ref}
                  />
                )}
              />
            </FormField>
            <FormField
              label={t('customers.form.creditDays')}
              hint={t('customers.form.creditDaysHint')}
              error={fieldError(errors.creditDays)}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={0}
                max={365}
                step={1}
                {...register('creditDays', { valueAsNumber: true })}
              />
            </FormField>
            <FormField
              label={t('customers.form.notes')}
              error={fieldError(errors.notes)}
              className="sm:col-span-2"
            >
              <Textarea {...register('notes')} />
            </FormField>
          </fieldset>

          <div className="flex flex-col gap-1">
            <Controller
              control={control}
              name="active"
              render={({ field }) => (
                <Switch
                  checked={field.value}
                  onChange={field.onChange}
                  label={t('customers.form.active')}
                />
              )}
            />
            <p className="pl-14 text-sm text-neutral-500">{t('customers.form.activeHint')}</p>
          </div>

          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </form>
      </Modal>
      <ConfirmDialog
        open={confirmDiscard}
        title={t('customers.discard.title')}
        message={t('customers.discard.body')}
        confirmLabel={t('customers.discard.confirm')}
        destructive
        onConfirm={onClose}
        onCancel={() => setConfirmDiscard(false)}
      />
    </>
  );
}
