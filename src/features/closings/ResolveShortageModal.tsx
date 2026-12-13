import { useId, useState } from 'react';
import { closingErrorMessage, resolveShortage } from '../../data/closingApi';
import {
  MAX_NOTE_LENGTH,
  RESOLUTIONS,
  mustAskStaff,
  resolutionNeedsNote,
  type RepShortage,
  type Resolution,
} from '../../lib/closings';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { Button, FormField, Modal, Select, Textarea, useToast } from '../../ui';

type Props = {
  shortage: RepShortage | null;
  /** What is missing, in words: "Tea · 3 pcs". */
  item: string;
  role: string;
  /** settings.stockAdjustApprovalValue in cents; 0 means no limit. */
  approvalValue: number;
  onClose: () => void;
};

/** Resolves a shortage as recovered, written off or waived. Mounted only while open. */
export function ResolveShortageModal(props: Props) {
  return props.shortage ? <ResolveForm {...props} shortage={props.shortage} /> : null;
}

function ResolveForm({
  shortage,
  item,
  role,
  approvalValue,
  onClose,
}: Props & { shortage: RepShortage }) {
  const formId = useId();
  const toast = useToast();
  const [resolution, setResolution] = useState<Resolution>('recovered');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = note.trim();
  const noteMissing = resolutionNeedsNote(resolution) && trimmed === '';
  const staffOnly = mustAskStaff(role, shortage.valueAtCost, approvalValue, resolution);

  const submit = async () => {
    if (noteMissing) {
      setError(t('shortages.resolve.noteRequired'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await resolveShortage(shortage.id, resolution, trimmed);
      toast.show(t('shortages.resolved'), { tone: 'success' });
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
      title={t('shortages.resolve.title')}
      description={t('shortages.resolve.body', { item, value: formatLkr(shortage.valueAtCost) })}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={busy} disabled={staffOnly}>
            {t('shortages.resolve.confirm')}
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
        className="flex flex-col gap-4"
      >
        <FormField label={t('shortages.resolve.how')}>
          <Select
            options={RESOLUTIONS.map((value) => ({
              value,
              label: t(`shortages.resolve.${value}`),
            }))}
            value={resolution}
            onChange={(event) => {
              setResolution(event.target.value as Resolution);
              setError(null);
            }}
          />
        </FormField>
        <FormField
          label={t('shortages.resolve.note')}
          required={resolutionNeedsNote(resolution)}
          error={error ?? undefined}
        >
          <Textarea
            rows={3}
            maxLength={MAX_NOTE_LENGTH}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </FormField>
        {shortage.kind === 'stock' && (
          <p className="text-sm text-neutral-500">{t('shortages.resolve.stockNote')}</p>
        )}
        {staffOnly && (
          <p role="status" className="text-sm text-amber-800">
            {t('shortages.resolve.staffOnly')}
          </p>
        )}
      </form>
    </Modal>
  );
}
