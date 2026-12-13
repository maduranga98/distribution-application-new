import { useId, useState } from 'react';
import { approveClosing, closingErrorMessage, rejectClosing } from '../../data/closingApi';
import { MAX_NOTE_LENGTH } from '../../lib/closings';
import { t } from '../../lib/i18n';
import { Button, FormField, Modal, Textarea, useToast } from '../../ui';

type Props = {
  /** Which decision is being made; null keeps the modal closed. */
  mode: 'approve' | 'reject' | null;
  closingId: string;
  onClose: () => void;
};

/**
 * Confirms approving a closing (with an optional note) or rejecting it (note
 * required). Both are consequential, so each asks first. Mounted only while open.
 */
export function ReviewClosingModal(props: Props) {
  return props.mode ? <ReviewForm {...props} mode={props.mode} /> : null;
}

function ReviewForm({ mode, closingId, onClose }: Props & { mode: 'approve' | 'reject' }) {
  const formId = useId();
  const toast = useToast();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = note.trim();
  const reject = mode === 'reject';

  const submit = async () => {
    if (reject && trimmed === '') {
      setError(t('closings.error.noteRequired'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (reject) {
        await rejectClosing(closingId, trimmed);
        toast.show(t('closings.rejected'), { tone: 'success' });
      } else {
        const result = await approveClosing(closingId, trimmed);
        toast.show(
          result.shortages > 0
            ? t('closings.approvedShortages', { count: result.shortages })
            : t('closings.approved'),
          { tone: 'success' },
        );
      }
      onClose();
    } catch (caught) {
      setError(closingErrorMessage(caught));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={t(reject ? 'closings.reject.title' : 'closings.approve.title')}
      description={t(reject ? 'closings.reject.body' : 'closings.approve.body')}
      size="sm"
      role="alertdialog"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={reject ? 'danger' : 'primary'}
            type="submit"
            form={formId}
            loading={busy}
          >
            {t(reject ? 'closings.reject.confirm' : 'closings.action.approve')}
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
      >
        <FormField
          label={t(reject ? 'closings.reject.note' : 'closings.approve.note')}
          required={reject}
          error={error ?? undefined}
        >
          <Textarea
            rows={3}
            maxLength={MAX_NOTE_LENGTH}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            autoFocus
          />
        </FormField>
      </form>
    </Modal>
  );
}
