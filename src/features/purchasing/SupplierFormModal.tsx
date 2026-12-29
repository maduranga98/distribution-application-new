import { useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useReadySession } from '../../app/session-context';
import { DuplicateSupplierError, saveSupplier } from '../../data/suppliersWrite';
import { t } from '../../lib/i18n';
import { toSupplierValues, type Supplier, type SupplierValues } from '../../lib/purchasing';
import { Button, FormField, Input, Modal, Switch, Textarea, useToast } from '../../ui';
import { fieldError } from '../settings/fieldError';
import { supplierResolver } from './supplierResolver';

type Props = {
  /** The supplier to edit, or null to create one. */
  supplier: Supplier | null;
  onClose: () => void;
};

export function SupplierFormModal({ supplier, onClose }: Props) {
  const session = useReadySession();
  const toast = useToast();
  const formId = useId();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const form = useForm<SupplierValues>({
    resolver: supplierResolver,
    defaultValues: toSupplierValues(supplier),
    mode: 'onTouched',
  });
  const {
    register,
    control,
    formState: { errors },
  } = form;

  const submit = form.handleSubmit(async (values) => {
    setFailed(false);
    setSaving(true);
    try {
      await saveSupplier({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        previous: supplier,
        values,
      });
      toast.show(t('purchasing.supplier.saved'), { tone: 'success' });
      onClose();
    } catch (caught) {
      if (caught instanceof DuplicateSupplierError) {
        form.setError('name', { message: 'purchasing.error.nameUsed' });
      } else {
        setFailed(true);
      }
      setSaving(false);
    }
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={t(supplier ? 'purchasing.supplier.editTitle' : 'purchasing.supplier.createTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {t('purchasing.supplier.save')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 pb-2">
        <FormField label={t('purchasing.supplier.name')} error={fieldError(errors.name)} required>
          <Input autoComplete="off" {...register('name')} />
        </FormField>
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label={t('purchasing.supplier.phone')} error={fieldError(errors.phone)}>
            <Input type="tel" autoComplete="off" {...register('phone')} />
          </FormField>
          <FormField label={t('purchasing.supplier.email')} error={fieldError(errors.email)}>
            <Input type="email" autoComplete="off" {...register('email')} />
          </FormField>
        </div>
        <FormField label={t('purchasing.supplier.address')} error={fieldError(errors.address)}>
          <Input autoComplete="off" {...register('address')} />
        </FormField>
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField
            label={t('purchasing.supplier.vatNumber')}
            error={fieldError(errors.vatNumber)}
          >
            <Input autoComplete="off" {...register('vatNumber')} />
          </FormField>
          <FormField
            label={t('purchasing.supplier.terms')}
            error={fieldError(errors.paymentTermsDays)}
          >
            <Input
              type="number"
              min={0}
              max={365}
              {...register('paymentTermsDays', { valueAsNumber: true })}
            />
          </FormField>
        </div>
        <FormField label={t('purchasing.supplier.notes')} error={fieldError(errors.notes)}>
          <Textarea rows={2} {...register('notes')} />
        </FormField>
        <Controller
          control={control}
          name="active"
          render={({ field }) => (
            <Switch
              checked={field.value}
              onChange={field.onChange}
              label={t('purchasing.supplier.active')}
            />
          )}
        />
        {failed && (
          <p role="alert" className="text-sm text-red-600">
            {t('purchasing.error.save')}
          </p>
        )}
      </form>
    </Modal>
  );
}
