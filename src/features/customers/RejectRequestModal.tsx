import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { FieldError, FieldErrors, Resolver } from 'react-hook-form';
import type { AuditActor } from '../../data/audit';
import { rejectRequest } from '../../data/customersWrite';
import { rejectSchema, type CustomerRequest, type RejectValues } from '../../lib/customerRequests';
import { t } from '../../lib/i18n';
import { Button, FormField, Modal, Textarea, useToast } from '../../ui';
import { fieldError } from '../settings/fieldError';

const resolver: Resolver<RejectValues> = (values) => {
  const result = rejectSchema.safeParse(values);
  if (result.success) return { values: result.data, errors: {} };
  const errors: Record<string, FieldError> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0] ?? '');
    if (field && !errors[field]) errors[field] = { type: issue.code, message: issue.message };
  }
  return { values: {}, errors: errors as unknown as FieldErrors<RejectValues> };
};

type Props = {
  companyId: string;
  actor: AuditActor;
  /** The request to reject; null keeps the dialog closed. */
  request: CustomerRequest | null;
  onClose: () => void;
};

export function RejectRequestModal({ request, ...rest }: Props) {
  // Mounted only while a request is chosen, so the form starts empty every time.
  return request ? <RejectForm request={request} {...rest} /> : null;
}

function RejectForm({ companyId, actor, request, onClose }: Props & { request: CustomerRequest }) {
  const toast = useToast();
  const formId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<RejectValues>({
    resolver,
    defaultValues: { reason: '' },
    mode: 'onTouched',
  });
  const {
    register,
    formState: { errors },
  } = form;

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    setSaving(true);
    try {
      await rejectRequest({ companyId, actor, request, reason: values.reason });
      toast.show(t('customers.requests.rejected'), { tone: 'success' });
      onClose();
    } catch {
      setError(t('customers.requests.error.reject'));
    } finally {
      setSaving(false);
    }
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={t('customers.requests.rejectTitle', { name: request.draft.name || request.id })}
      description={t('customers.requests.rejectBody')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} variant="danger" loading={saving}>
            {t('customers.requests.reject')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <FormField
          label={t('customers.requests.reason')}
          error={fieldError(errors.reason)}
          required
        >
          <Textarea autoFocus {...register('reason')} />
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
