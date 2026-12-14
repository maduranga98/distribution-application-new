import { useId, useState } from 'react';
import { cashbookErrorMessage, recordBankDeposit } from '../../data/cashbookApi';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { Button, FormField, Input, Modal, MoneyInput, useToast } from '../../ui';

type Props = { open: boolean; date: string; onClose: () => void };

/** Takes cash to the bank. Mounted only while open; one request id per opening, so a retry is the same deposit. */
export function BankDepositModal(props: Props) {
  return props.open ? <DepositForm {...props} /> : null;
}

function DepositForm({ date, onClose }: Props) {
  const formId = useId();
  const toast = useToast();
  const [requestId] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState<number | null>(null);
  const [bank, setBank] = useState('');
  const [reference, setReference] = useState('');
  const [day, setDay] = useState(date);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (amount === null || amount <= 0 || bank.trim() === '' || day === '') {
      setError(t('cashbook.deposit.error.missing'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await recordBankDeposit({
        amount,
        bank: bank.trim(),
        date: day,
        reference: reference.trim(),
        requestId,
      });
      toast.show(t('cashbook.deposit.saved'), { tone: 'success' });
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
      title={t('cashbook.deposit.title')}
      description={t('cashbook.deposit.body')}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            {t('cashbook.deposit.save')}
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
        <FormField label={t('cashbook.deposit.amount')} required>
          <MoneyInput value={amount} onChange={setAmount} />
        </FormField>
        <FormField label={t('cashbook.deposit.bank')} required>
          <Input maxLength={80} value={bank} onChange={(event) => setBank(event.target.value)} />
        </FormField>
        <FormField label={t('cashbook.deposit.reference')}>
          <Input
            maxLength={60}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
          />
        </FormField>
        <FormField label={t('cashbook.deposit.date')} required>
          <Input
            type="date"
            max={todayColombo()}
            value={day}
            onChange={(event) => setDay(event.target.value)}
          />
        </FormField>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
