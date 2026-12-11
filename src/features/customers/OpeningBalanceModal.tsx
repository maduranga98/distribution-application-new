import { useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import type { FieldError, FieldErrors, Resolver } from 'react-hook-form';
import type { AuditActor } from '../../data/audit';
import { OpeningExistsError, saveOpeningBalance } from '../../data/customersWrite';
import { openingSchema, type Customer, type OpeningValues } from '../../lib/customers';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { Button, FormField, Input, Modal, MoneyInput, Textarea, useToast } from '../../ui';
import { fieldError } from '../settings/fieldError';

type FormValues = Omit<OpeningValues, 'amount'> & { amount: number | null };

const resolver: Resolver<FormValues> = (values) => {
  const result = openingSchema.safeParse(values);
  if (result.success) return { values: result.data, errors: {} };
  const errors: Record<string, FieldError> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0] ?? '');
    if (field && !errors[field]) errors[field] = { type: issue.code, message: issue.message };
  }
  return { values: {}, errors: errors as unknown as FieldErrors<FormValues> };
};

type Props = {
  companyId: string;
  actor: AuditActor;
  /** The customer to record the opening balance for; null keeps the dialog closed. */
  customer: Customer | null;
  onClose: () => void;
};

export function OpeningBalanceModal({ customer, ...rest }: Props) {
  return customer ? <OpeningForm customer={customer} {...rest} /> : null;
}

function OpeningForm({ companyId, actor, customer, onClose }: Props & { customer: Customer }) {
  const toast = useToast();
  const formId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = todayColombo();
  const form = useForm<FormValues>({
    resolver,
    defaultValues: { amount: null, date: today, note: '' },
    mode: 'onTouched',
  });
  const {
    register,
    control,
    formState: { errors },
  } = form;

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    setSaving(true);
    try {
      await saveOpeningBalance({
        companyId,
        actor,
        customer,
        amount: values.amount ?? 0,
        date: values.date,
        note: values.note,
      });
      toast.show(t('customers.opening.saved'), { tone: 'success' });
      onClose();
    } catch (caught) {
      setError(
        caught instanceof OpeningExistsError
          ? t('customers.opening.exists')
          : t('customers.opening.error'),
      );
    } finally {
      setSaving(false);
    }
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={t('customers.opening.title', { name: customer.name })}
      description={t('customers.opening.body')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {t('customers.opening.save')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5">
        <FormField
          label={t('customers.opening.amount')}
          hint={t('customers.opening.amountHint')}
          error={fieldError(errors.amount)}
          required
        >
          <Controller
            control={control}
            name="amount"
            render={({ field }) => (
              <MoneyInput
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                ref={field.ref}
                autoFocus
              />
            )}
          />
        </FormField>
        <FormField label={t('customers.opening.date')} error={fieldError(errors.date)} required>
          <Input type="date" max={today} {...register('date')} />
        </FormField>
        <FormField label={t('customers.opening.note')} error={fieldError(errors.note)}>
          <Textarea {...register('note')} />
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
