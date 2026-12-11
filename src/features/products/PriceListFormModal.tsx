import { useId, useState } from 'react';
import {
  Controller,
  useForm,
  type FieldError,
  type FieldErrors,
  type Resolver,
} from 'react-hook-form';
import { useReadySession } from '../../app/session-context';
import { DuplicateListError, PriceListInUseError, savePriceList } from '../../data/priceListsWrite';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import {
  emptyPriceListValues,
  findListNameConflict,
  priceListSchema,
  type PriceList,
  type PriceListValues,
} from '../../lib/priceLists';
import { Button, ConfirmDialog, FormField, Input, Modal, Switch, useToast } from '../../ui';
import { fieldError } from '../settings/fieldError';

type Props = {
  open: boolean;
  onClose: () => void;
  /** The list to edit, or null to create one. */
  list: PriceList | null;
  /** Every list, for instant duplicate checks (the server re-checks on save). */
  lists: readonly PriceList[];
  onSaved?: (id: string) => void;
};

const resolver: Resolver<PriceListValues> = (values) => {
  const result = priceListSchema.safeParse(values);
  if (result.success) return { values: result.data, errors: {} };
  const errors: Record<string, FieldError> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0] ?? '');
    if (field && !errors[field]) errors[field] = { type: issue.code, message: issue.message };
  }
  return { values: {}, errors: errors as unknown as FieldErrors<PriceListValues> };
};

export function PriceListFormModal(props: Props) {
  // Mounted only while open, so the form starts fresh every time.
  return props.open ? <FormModal {...props} /> : null;
}

function FormModal({ onClose, list, lists, onSaved }: Props) {
  const session = useReadySession();
  const toast = useToast();
  const formId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const form = useForm<PriceListValues>({
    resolver,
    defaultValues: list
      ? { name: list.name, effectiveFrom: list.effectiveFrom, active: list.active }
      : emptyPriceListValues(todayColombo()),
    mode: 'onTouched',
  });
  const {
    register,
    control,
    setError: setFieldError,
    formState: { errors, isDirty },
  } = form;

  const close = () => {
    if (isDirty && !saving) setConfirmDiscard(true);
    else onClose();
  };

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    if (findListNameConflict(values.name, lists, list?.id ?? null)) {
      setFieldError('name', { message: 'products.priceLists.error.nameUsed' });
      return;
    }
    setSaving(true);
    try {
      const id = await savePriceList({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        previous: list,
        values,
      });
      toast.show(list ? t('products.priceLists.saved') : t('products.priceLists.created'), {
        tone: 'success',
      });
      onSaved?.(id);
      onClose();
    } catch (caught) {
      if (caught instanceof DuplicateListError) {
        setFieldError('name', { message: 'products.priceLists.error.nameUsed' });
      } else if (caught instanceof PriceListInUseError) {
        setError(t('products.priceLists.error.inUse'));
      } else {
        setError(t('products.error.save'));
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
        size="md"
        title={list ? t('products.priceLists.editTitle') : t('products.priceLists.createTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form={formId} loading={saving}>
              {list ? t('products.form.save') : t('products.priceLists.create')}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 pb-2">
          <FormField
            label={t('products.priceLists.name')}
            hint={t('products.priceLists.nameHint')}
            error={fieldError(errors.name)}
            required
          >
            <Input autoComplete="off" {...register('name')} />
          </FormField>
          <FormField
            label={t('products.priceLists.effectiveFrom')}
            hint={t('products.priceLists.effectiveFromHint')}
            error={fieldError(errors.effectiveFrom)}
            required
          >
            <Input type="date" {...register('effectiveFrom')} />
          </FormField>
          {list && (
            <div className="flex flex-col gap-1">
              <Controller
                control={control}
                name="active"
                render={({ field }) => (
                  <Switch
                    checked={field.value}
                    onChange={field.onChange}
                    label={t('products.priceLists.active')}
                  />
                )}
              />
              <p className="pl-14 text-sm text-neutral-500">
                {t('products.priceLists.activeHint')}
              </p>
            </div>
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
