import { useId, useState } from 'react';
import {
  Controller,
  useForm,
  type FieldError,
  type FieldErrors,
  type Resolver,
} from 'react-hook-form';
import { useReadySession } from '../../app/session-context';
import { removeOverride, saveOverride } from '../../data/priceListsWrite';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import {
  overrideSchema,
  type OverrideValues,
  type PriceList,
  type PriceListItem,
} from '../../lib/priceLists';
import type { Product } from '../../lib/products';
import { Button, ConfirmDialog, FormField, Modal, MoneyInput, useToast } from '../../ui';
import { fieldError } from '../settings/fieldError';

type Props = {
  list: PriceList;
  product: Product;
  /** The override document for this product, if one exists (removed ones included). */
  existing: PriceListItem | null;
  onClose: () => void;
};

function createResolver(mrp: number): Resolver<OverrideValues> {
  const schema = overrideSchema(mrp);
  return (values) => {
    const result = schema.safeParse(values);
    if (result.success) return { values: result.data, errors: {} };
    const errors: Record<string, FieldError> = {};
    for (const issue of result.error.issues) {
      const field = String(issue.path[0] ?? '');
      if (field && !errors[field]) errors[field] = { type: issue.code, message: issue.message };
    }
    return { values: {}, errors: errors as unknown as FieldErrors<OverrideValues> };
  };
}

/** Set or change one product's override on a price list. Mounted only while open. */
export function OverrideFormModal({ list, product, existing, onClose }: Props) {
  const session = useReadySession();
  const toast = useToast();
  const formId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const active = existing?.active === true;

  const form = useForm<OverrideValues>({
    resolver: createResolver(product.mrp),
    defaultValues: {
      companyPrice: active ? existing.companyPrice : null,
      distributorPrice: active ? existing.distributorPrice : null,
    },
    mode: 'onTouched',
  });
  const {
    control,
    formState: { errors },
  } = form;

  const actor = {
    uid: session.user.uid,
    email: session.user.email,
    displayName: session.user.displayName,
    role: session.role,
  };

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    setSaving(true);
    try {
      await saveOverride({
        companyId: session.companyId,
        actor,
        list,
        productId: product.id,
        existing,
        values,
      });
      toast.show(t('products.overrides.saved'), { tone: 'success' });
      onClose();
    } catch {
      setError(t('products.error.save'));
    } finally {
      setSaving(false);
    }
  });

  const remove = async () => {
    if (!existing) return;
    setSaving(true);
    try {
      await removeOverride({ companyId: session.companyId, actor, list, item: existing });
      toast.show(t('products.overrides.removed'), { tone: 'success' });
      onClose();
    } catch {
      setError(t('products.error.save'));
      setConfirmRemove(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Modal
        open
        onClose={onClose}
        size="md"
        title={t('products.overrides.formTitle', { name: product.name })}
        description={t('products.overrides.formBody', {
          code: product.code,
          mrp: formatLkr(product.mrp),
        })}
        footer={
          <>
            {active && (
              <Button
                variant="ghost"
                className="mr-auto"
                disabled={saving}
                onClick={() => setConfirmRemove(true)}
              >
                {t('products.overrides.remove')}
              </Button>
            )}
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form={formId} loading={saving}>
              {t('products.overrides.save')}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 pb-2">
          <FormField
            label={t('products.col.companyPrice')}
            hint={t('products.overrides.standard', { price: formatLkr(product.companyPrice) })}
            error={fieldError(errors.companyPrice)}
          >
            <Controller
              control={control}
              name="companyPrice"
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
            label={t('products.col.distributorPrice')}
            hint={t('products.overrides.standard', { price: formatLkr(product.distributorPrice) })}
            error={fieldError(errors.distributorPrice)}
          >
            <Controller
              control={control}
              name="distributorPrice"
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
          <p className="text-sm text-neutral-500">{t('products.overrides.blankNote')}</p>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </form>
      </Modal>
      <ConfirmDialog
        open={confirmRemove}
        title={t('products.overrides.removeTitle', { name: product.name })}
        message={t('products.overrides.removeBody')}
        confirmLabel={t('products.overrides.remove')}
        destructive
        loading={saving}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmRemove(false)}
      />
    </>
  );
}
