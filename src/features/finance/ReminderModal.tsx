import { useMemo, useState } from 'react';
import { creditErrorMessage, sendCreditReminders } from '../../data/creditApi';
import { previewReminders, type ReminderShop } from '../../lib/creditReminder';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { Button, Modal, useToast } from '../../ui';

type Props = {
  open: boolean;
  shops: readonly ReminderShop[];
  template: string;
  /** Cents per SMS part: the Dialog rate set in Settings. */
  costPerPart: number;
  smsEnabled: boolean;
  onClose: () => void;
  onSent: () => void;
};

/** Shows what each shop would be texted and what it costs, and sends after a confirmation. */
export function ReminderModal(props: Props) {
  // Mounted only while open, so every opening gets its own request id.
  return props.open ? <Body {...props} /> : null;
}

function newRequestId(): string {
  return globalThis.crypto.randomUUID();
}

function Body({ shops, template, costPerPart, smsEnabled, onClose, onSent }: Props) {
  const toast = useToast();
  const [requestId] = useState(newRequestId);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preview = useMemo(
    () => previewReminders(template, shops, costPerPart),
    [template, shops, costPerPart],
  );

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      const result = await sendCreditReminders(
        preview.rows.map((row) => row.id),
        requestId,
      );
      toast.show(
        t('credit.remind.sent', {
          queued: result.queued + result.alreadyQueued,
          skipped: result.skipped.length,
        }),
        { tone: 'success' },
      );
      onSent();
      onClose();
    } catch (caught) {
      setError(creditErrorMessage(caught));
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={t('credit.remind.title')}
      description={t('credit.remind.body')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            loading={sending}
            disabled={!smsEnabled || preview.messages === 0}
            onClick={() => void send()}
          >
            {t('credit.remind.confirm', { count: preview.messages, cost: formatLkr(preview.cost) })}
          </Button>
        </>
      }
    >
      {!smsEnabled && (
        <p role="status" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {t('credit.error.smsOff')}
        </p>
      )}
      <dl className="mb-4 grid grid-cols-3 gap-4 text-sm">
        <div>
          <dt className="text-neutral-500">{t('credit.remind.messages')}</dt>
          <dd className="font-medium tabular-nums">{preview.messages}</dd>
        </div>
        <div>
          <dt className="text-neutral-500">{t('credit.remind.parts')}</dt>
          <dd className="font-medium tabular-nums">{preview.parts}</dd>
        </div>
        <div>
          <dt className="text-neutral-500">
            {t('credit.remind.cost', { rate: formatLkr(costPerPart) })}
          </dt>
          <dd className="font-medium tabular-nums">{formatLkr(preview.cost)}</dd>
        </div>
      </dl>
      {preview.rows[0] && (
        <div className="mb-4">
          <p className="mb-1 text-sm text-neutral-500">
            {t('credit.remind.sample', { name: preview.rows[0].name })}
          </p>
          <p className="whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-neutral-100 px-4 py-3 text-sm text-neutral-900">
            {preview.rows[0].text}
          </p>
        </div>
      )}
      {preview.skipped.length > 0 && (
        <p className="text-sm text-neutral-500" role="status">
          {t('credit.remind.skipped', { count: preview.skipped.length })}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      )}
    </Modal>
  );
}
