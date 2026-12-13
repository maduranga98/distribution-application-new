import { useState } from 'react';
import { financeErrorMessage, setPaymentStatus } from '../../data/paymentsApi';
import { nextStatuses, type Payment } from '../../lib/payments';
import { t } from '../../lib/i18n';
import { Button, ConfirmDialog, useToast } from '../../ui';
import { ReasonModal } from '../grn/ReasonModal';
import { BounceModal } from './BounceModal';

type Props = {
  payment: Payment;
  /** Whether the signed-in user may change this payment's status. */
  allowed: boolean;
  size?: 'sm' | 'md';
};

type Dialog = 'bank' | 'bounce' | 'cancel' | null;

/**
 * Banked, bounced and cancelled for a payment. Bouncing and cancelling take
 * the money back off the balance (once, by the payment function) and ask for a
 * reason; banking asks for confirmation. Hidden once nothing more can be done.
 */
export function PaymentActions({ payment, allowed, size = 'md' }: Props) {
  const toast = useToast();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const next = nextStatuses(payment.status);
  if (!allowed || next.length === 0) return null;
  const label = payment.receiptNo || payment.id;

  const close = () => {
    setDialog(null);
    setError(null);
  };

  const bank = async () => {
    setBusy(true);
    setError(null);
    try {
      await setPaymentStatus(payment.id, 'banked', '');
      toast.show(t('payments.toast.banked', { number: label }), { tone: 'success' });
      close();
    } catch (caught) {
      setError(financeErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const reverse = (status: 'bounced' | 'cancelled') => async (reason: string) => {
    try {
      await setPaymentStatus(payment.id, status, reason);
    } catch (caught) {
      throw new Error(financeErrorMessage(caught), { cause: caught });
    }
    toast.show(t(`payments.toast.${status}`, { number: label }), { tone: 'success' });
    close();
  };

  const bounce = async (values: { reason: string; charge: number; date: string }) => {
    try {
      await setPaymentStatus(payment.id, 'bounced', values.reason, {
        charge: values.charge,
        date: values.date,
      });
    } catch (caught) {
      throw new Error(financeErrorMessage(caught), { cause: caught });
    }
    toast.show(t('payments.toast.bounced', { number: label }), { tone: 'success' });
    close();
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {next.includes('banked') && (
        <Button size={size} variant="secondary" onClick={() => setDialog('bank')}>
          {t('payments.action.bank')}
        </Button>
      )}
      {next.includes('bounced') && (
        <Button size={size} variant="secondary" onClick={() => setDialog('bounce')}>
          {t('payments.action.bounce')}
        </Button>
      )}
      {next.includes('cancelled') && (
        <Button
          size={size}
          variant="ghost"
          className="text-red-700"
          onClick={() => setDialog('cancel')}
        >
          {t('payments.action.cancel')}
        </Button>
      )}

      <ConfirmDialog
        open={dialog === 'bank'}
        title={t('payments.bank.title', { number: label })}
        message={error ?? t('payments.bank.body')}
        confirmLabel={t('payments.action.bank')}
        loading={busy}
        onCancel={close}
        onConfirm={() => void bank()}
      />
      <BounceModal
        open={dialog === 'bounce'}
        title={t('payments.bounce.title', { number: label })}
        onClose={close}
        onSubmit={bounce}
      />
      <ReasonModal
        open={dialog === 'cancel'}
        title={t('payments.cancel.title', { number: label })}
        description={t('payments.cancel.body')}
        label={t('payments.reason')}
        confirmLabel={t('payments.action.cancel')}
        required
        onClose={close}
        onSubmit={reverse('cancelled')}
      />
    </div>
  );
}
