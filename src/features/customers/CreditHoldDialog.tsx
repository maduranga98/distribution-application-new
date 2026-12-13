import { useId, useState } from 'react';
import { creditErrorMessage, setCreditHold } from '../../data/creditApi';
import type { Customer } from '../../lib/customers';
import { t } from '../../lib/i18n';
import { Button, ConfirmDialog, FormField, Modal, Textarea, useToast } from '../../ui';

type Props = { customer: Customer; open: boolean; onClose: () => void };

/** Put a shop on credit hold (with a reason) or release it. The change is made by the setCreditHold function. */
export function CreditHoldDialog({ customer, open, onClose }: Props) {
  if (!open) return null;
  return customer.creditHold ? (
    <ReleaseDialog customer={customer} onClose={onClose} />
  ) : (
    <HoldForm customer={customer} onClose={onClose} />
  );
}

function HoldForm({ customer, onClose }: Omit<Props, 'open'>) {
  const toast = useToast();
  const formId = useId();
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = reason.trim();
  const invalid = trimmed === '' || trimmed.length > 200;

  const submit = async () => {
    setTouched(true);
    if (invalid) return;
    setSaving(true);
    setError(null);
    try {
      await setCreditHold(customer.id, true, trimmed);
      toast.show(t('credit.hold.done'), { tone: 'success' });
      onClose();
    } catch (caught) {
      setError(creditErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('credit.hold.title', { name: customer.name })}
      description={t('credit.hold.body')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} variant="danger" loading={saving}>
            {t('credit.hold.action')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <FormField
          label={t('credit.hold.reason')}
          required
          error={touched && invalid ? t('credit.error.reason') : undefined}
        >
          <Textarea
            autoFocus
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
          />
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

function ReleaseDialog({ customer, onClose }: Omit<Props, 'open'>) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);

  const release = async () => {
    setSaving(true);
    try {
      await setCreditHold(customer.id, false, '');
      toast.show(t('credit.release.done'), { tone: 'success' });
      onClose();
    } catch (caught) {
      toast.show(creditErrorMessage(caught), { tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <ConfirmDialog
      open
      title={t('credit.release.title', { name: customer.name })}
      message={t('credit.release.body')}
      confirmLabel={t('credit.release.action')}
      loading={saving}
      onConfirm={() => void release()}
      onCancel={onClose}
    />
  );
}
