import { useState } from 'react';
import { MAX_PAYMENT_CENTS } from '../../lib/payments';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { Button, FormField, Input, Modal, MoneyInput, Textarea } from '../../ui';

type Props = {
  open: boolean;
  title: string;
  /** Throws or rejects with a readable message to keep the modal open and show it. */
  onSubmit: (values: { reason: string; charge: number; date: string }) => Promise<void>;
  onClose: () => void;
};

/** Marks a cheque bounced: a reason, the date, and the bank's fee if there was one. */
export function BounceModal(props: Props) {
  return props.open ? <Body {...props} /> : null;
}

function Body({ title, onSubmit, onClose }: Props) {
  const today = todayColombo();
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(today);
  const [charge, setCharge] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (reason.trim() === '') return setError(t('grn.error.reasonRequired'));
    if (date === '' || date > today) return setError(t('payments.bounce.dateError'));
    if (charge !== null && charge > MAX_PAYMENT_CENTS) return setError(t('payments.error.amount'));
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ reason: reason.trim(), charge: charge ?? 0, date });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('error.generic'));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      description={t('payments.bounce.body')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button loading={busy} onClick={() => void submit()}>
            {t('payments.action.bounce')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <FormField label={t('payments.reason')} required>
          <Textarea
            value={reason}
            maxLength={200}
            onChange={(event) => setReason(event.target.value)}
            rows={2}
          />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('payments.bounce.date')} required>
            <Input
              type="date"
              value={date}
              max={today}
              onChange={(event) => setDate(event.target.value)}
            />
          </FormField>
          <FormField label={t('payments.bounce.charge')} hint={t('payments.bounce.chargeHint')}>
            <MoneyInput value={charge} onChange={setCharge} placeholder="0.00" />
          </FormField>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
