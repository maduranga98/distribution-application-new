import { useId, useState } from 'react';
import { MAX_REASON_LENGTH } from '../../lib/grn';
import { t } from '../../lib/i18n';
import { Button, FormField, Modal, Textarea } from '../../ui';

type Props = {
  open: boolean;
  title: string;
  description: string;
  label: string;
  confirmLabel: string;
  /** Reject needs a reason; cancel does not. */
  required: boolean;
  onClose: () => void;
  /** Throws or rejects with a readable message to keep the modal open and show it. */
  onSubmit: (reason: string) => Promise<void>;
};

/** Asks for a reason, then runs a destructive GRN action. Mounted only while open. */
export function ReasonModal(props: Props) {
  return props.open ? <ReasonForm {...props} /> : null;
}

function ReasonForm({
  title,
  description,
  label,
  confirmLabel,
  required,
  onClose,
  onSubmit,
}: Props) {
  const formId = useId();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = reason.trim();
  const missing = required && trimmed === '';

  const submit = async () => {
    if (missing) {
      setError(t('grn.error.reasonRequired'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(trimmed);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('error.generic'));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" type="submit" form={formId} loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        className="flex flex-col gap-3"
      >
        <FormField label={label} required={required} error={error ?? undefined}>
          <Textarea
            rows={3}
            maxLength={MAX_REASON_LENGTH}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            autoFocus
          />
        </FormField>
      </form>
    </Modal>
  );
}
