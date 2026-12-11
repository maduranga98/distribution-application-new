import { useState } from 'react';
import { billErrorMessage, cancelBill, resendBillNotice } from '../../data/billApi';
import { downloadBillPdf, loadPdfLogo, printBillPdf } from '../../lib/billPdf';
import type { BillLayout, BillPrintInput } from '../../lib/billPrint';
import type { Bill } from '../../lib/bills';
import { t } from '../../lib/i18n';
import { Button, ConfirmDialog, Select, useToast } from '../../ui';
import { ReasonModal } from '../grn/ReasonModal';

type Props = {
  bill: Bill;
  /** What the printed bill needs besides the bill itself. */
  print: Omit<BillPrintInput, 'bill'>;
  logoUrl: string;
  role: string;
};

type Dialog = 'cancel' | 'resend' | null;

/**
 * What a user can do with a bill: print it or save it as a PDF (A4 or a
 * compact receipt), send the distributor the notice again (owner and manager)
 * and cancel it (owner only, only while nothing is paid).
 */
export function BillActions({ bill, print, logoUrl, role }: Props) {
  const toast = useToast();
  const [layout, setLayout] = useState<BillLayout>('a4');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState<'print' | 'pdf' | 'resend' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const staff = role === 'owner' || role === 'manager';
  const cancelled = bill.status === 'cancelled';
  const canCancel = role === 'owner' && bill.status === 'issued' && bill.paidAmount === 0;
  const canResend = staff && !cancelled;

  const output = async (kind: 'print' | 'pdf') => {
    setBusy(kind);
    try {
      const logo = await loadPdfLogo(logoUrl);
      const input: BillPrintInput = { ...print, bill };
      if (kind === 'print') printBillPdf(input, layout, logo);
      else downloadBillPdf(input, layout, logo);
    } catch {
      toast.show(t('bills.error.pdf'), { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const close = () => {
    setDialog(null);
    setError(null);
  };

  const resend = async () => {
    setBusy('resend');
    setError(null);
    try {
      const result = await resendBillNotice(bill.id);
      const channels = result.channels.map((channel) => t(`bills.channel.${channel}`)).join(', ');
      toast.show(t('bills.toast.noticeSent', { channels }), { tone: 'success' });
      close();
    } catch (caught) {
      setError(billErrorMessage(caught));
    } finally {
      setBusy(null);
    }
  };

  const cancel = async (reason: string) => {
    try {
      await cancelBill(bill.id, reason);
    } catch (caught) {
      throw new Error(billErrorMessage(caught), { cause: caught });
    }
    toast.show(t('bills.toast.cancelled', { number: bill.billNo }), { tone: 'success' });
    close();
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        value={layout}
        onChange={(event) => setLayout(event.target.value === 'receipt' ? 'receipt' : 'a4')}
        aria-label={t('bills.action.layout')}
        className="w-44"
        options={[
          { value: 'a4', label: t('bills.layout.a4') },
          { value: 'receipt', label: t('bills.layout.receipt') },
        ]}
      />
      <Button
        loading={busy === 'print'}
        disabled={busy !== null}
        onClick={() => void output('print')}
      >
        {t('bills.action.print')}
      </Button>
      <Button
        variant="secondary"
        loading={busy === 'pdf'}
        disabled={busy !== null}
        onClick={() => void output('pdf')}
      >
        {t('bills.action.pdf')}
      </Button>
      {canResend && (
        <Button variant="secondary" disabled={busy !== null} onClick={() => setDialog('resend')}>
          {t('bills.action.resend')}
        </Button>
      )}
      {canCancel && (
        <Button variant="ghost" className="text-red-700" onClick={() => setDialog('cancel')}>
          {t('bills.action.cancel')}
        </Button>
      )}

      <ConfirmDialog
        open={dialog === 'resend'}
        title={t('bills.resend.title', { number: bill.billNo })}
        message={error ?? t('bills.resend.body')}
        confirmLabel={t('bills.action.resend')}
        loading={busy === 'resend'}
        onCancel={close}
        onConfirm={() => void resend()}
      />
      <ReasonModal
        open={dialog === 'cancel'}
        title={t('bills.cancel.title', { number: bill.billNo })}
        description={t('bills.cancel.body')}
        label={t('bills.cancel.reason')}
        confirmLabel={t('bills.action.cancel')}
        required
        onClose={close}
        onSubmit={cancel}
      />
    </div>
  );
}
