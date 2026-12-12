import { useId, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import type { FieldError, FieldErrors, Resolver } from 'react-hook-form';
import type { AuditActor } from '../../data/audit';
import { addBalanceAdjustment, financeErrorMessage } from '../../data/paymentsApi';
import {
  ADJUSTMENT_DIRECTIONS,
  ADJUSTMENT_TYPES,
  ADJUSTMENT_TYPE_KEYS,
  MAX_ADJUSTMENT_REASON,
  adjustmentFormSchema,
  emptyAdjustmentForm,
  toAdjustmentWrite,
  type AdjustmentFormValues,
} from '../../lib/adjustments';
import { todayColombo } from '../../lib/dates';
import type { PartyType } from '../../lib/financeSources';
import { t } from '../../lib/i18n';
import { newId } from '../../lib/ids';
import { Button, FormField, Input, Modal, MoneyInput, Select, Textarea, useToast } from '../../ui';
import { fieldError } from '../settings/fieldError';

type FormValues = Omit<AdjustmentFormValues, 'amount'> & { amount: number | null };

const resolver: Resolver<FormValues> = (values) => {
  const result = adjustmentFormSchema.safeParse(values);
  if (result.success) return { values: { ...result.data }, errors: {} };
  const errors: Record<string, FieldError> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0] ?? '');
    if (field && !errors[field]) errors[field] = { type: issue.code, message: issue.message };
  }
  return { values: {}, errors: errors as unknown as FieldErrors<FormValues> };
};

type Props = {
  open: boolean;
  companyId: string;
  actor: AuditActor;
  partyType: PartyType;
  partyId: string;
  partyName: string;
  /** The distributor the party belongs to (the party itself for a distributor). */
  distributorId: string;
  onClose: () => void;
  onSaved: () => void;
};

/** The owner's manual balance adjustment. Mounted only while open. */
export function AdjustmentModal(props: Props) {
  return props.open ? <AdjustmentForm {...props} /> : null;
}

function AdjustmentForm({
  companyId,
  actor,
  partyType,
  partyId,
  partyName,
  distributorId,
  onClose,
  onSaved,
}: Props) {
  const toast = useToast();
  const formId = useId();
  const [adjustmentId] = useState(() => newId());
  const today = todayColombo();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { register, control, handleSubmit, formState } = useForm<FormValues>({
    resolver,
    defaultValues: { ...emptyAdjustmentForm(today), amount: null },
    mode: 'onTouched',
  });
  const { errors } = formState;
  const direction = useWatch({ control, name: 'direction' });

  const submit = handleSubmit(async (values) => {
    const parsed = adjustmentFormSchema.safeParse(values);
    if (!parsed.success) return;
    setSaving(true);
    setError(null);
    try {
      await addBalanceAdjustment({
        companyId,
        actor,
        id: adjustmentId,
        write: toAdjustmentWrite(parsed.data, { partyType, partyId, distributorId }),
      });
      toast.show(t('adjust.saved'), { tone: 'success' });
      onSaved();
      onClose();
    } catch (caught) {
      setError(financeErrorMessage(caught));
      setSaving(false);
    }
  });

  return (
    <Modal
      open
      onClose={saving ? () => undefined : onClose}
      title={t('adjust.title', { name: partyName })}
      description={t('adjust.body')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {t('adjust.save')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5">
        <FormField label={t('adjust.field.type')} error={fieldError(errors.type)} required>
          <Select
            options={ADJUSTMENT_TYPES.map((value) => ({ value, label: t(ADJUSTMENT_TYPE_KEYS[value]) }))}
            {...register('type')}
          />
        </FormField>
        <FormField
          label={t('adjust.field.direction')}
          hint={t(direction === 'increase' ? 'adjust.hint.increase' : 'adjust.hint.decrease')}
          error={fieldError(errors.direction)}
          required
        >
          <Select
            options={ADJUSTMENT_DIRECTIONS.map((value) => ({ value, label: t(`adjust.direction.${value}`) }))}
            {...register('direction')}
          />
        </FormField>
        <FormField label={t('adjust.field.amount')} error={fieldError(errors.amount)} required>
          <Controller
            control={control}
            name="amount"
            render={({ field }) => (
              <MoneyInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} ref={field.ref} />
            )}
          />
        </FormField>
        <FormField label={t('adjust.field.date')} error={fieldError(errors.date)} required>
          <Input type="date" {...register('date')} />
        </FormField>
        <FormField label={t('adjust.field.reason')} error={fieldError(errors.reason)} required>
          <Textarea rows={3} maxLength={MAX_ADJUSTMENT_REASON} {...register('reason')} />
        </FormField>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
