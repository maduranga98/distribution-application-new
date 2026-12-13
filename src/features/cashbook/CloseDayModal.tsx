import { useId, useState } from 'react';
import { cashbookErrorMessage, closeCashDay } from '../../data/cashbookApi';
import { cashDifference } from '../../lib/cashbook';
import { formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { Button, FormField, Modal, MoneyInput, useToast } from '../../ui';

type Props = { open: boolean; date: string; closing: number; onClose: () => void };

/**
 * Records the cash counted for the day. A difference is shown and saved, never
 * blocked. Mounted only while open.
 */
export function CloseDayModal(props: Props) {
  return props.open ? <CloseForm {...props} /> : null;
}

function CloseForm({ date, closing, onClose }: Props) {
  const formId = useId();
  const toast = useToast();
  const [counted, setCounted] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const difference = counted === null ? null : cashDifference(closing, counted);

  const submit = async () => {
    if (counted === null) {
      setError(t('cashbook.close.error.missing'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await closeCashDay(date, counted);
      toast.show(t('cashbook.close.saved'), { tone: 'success' });
      onClose();
    } catch (caught) {
      setError(cashbookErrorMessage(caught));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={t('cashbook.close.title', { date: formatDate(date) })}
      description={t('cashbook.close.body', { closing: formatLkr(closing) })}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            {t('cashbook.close.save')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <FormField label={t('cashbook.close.counted')} required>
          <MoneyInput value={counted} onChange={setCounted} autoFocus />
        </FormField>
        {difference !== null && (
          <p
            className={`text-sm font-medium tabular-nums ${difference === 0 ? 'text-neutral-600' : difference < 0 ? 'text-red-700' : 'text-amber-700'}`}
          >
            {t('cashbook.close.difference', { value: formatLkr(difference) })}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
