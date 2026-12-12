import { useState } from 'react';
import { loadPdfLogo } from '../../lib/billPdf';
import { t } from '../../lib/i18n';
import { downloadReceiptPdf, printReceiptPdf } from '../../lib/receiptPdf';
import type { ReceiptInput, ReceiptLayout } from '../../lib/receiptPrint';
import { Button, Select, useToast } from '../../ui';

type Props = {
  input: ReceiptInput;
  logoUrl: string;
};

/** Print the payment receipt or save it as a PDF, on half an A4 or an 80 mm roll. */
export function ReceiptActions({ input, logoUrl }: Props) {
  const toast = useToast();
  const [layout, setLayout] = useState<ReceiptLayout>('a4');
  const [busy, setBusy] = useState<'print' | 'pdf' | null>(null);

  const output = async (kind: 'print' | 'pdf') => {
    setBusy(kind);
    try {
      const logo = layout === 'a4' ? await loadPdfLogo(logoUrl) : null;
      if (kind === 'print') printReceiptPdf(input, layout, logo);
      else downloadReceiptPdf(input, layout, logo);
    } catch {
      toast.show(t('payments.error.pdf'), { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        value={layout}
        onChange={(event) => setLayout(event.target.value === 'roll' ? 'roll' : 'a4')}
        aria-label={t('payments.receipt.layout')}
        className="w-44"
        options={[
          { value: 'a4', label: t('payments.receipt.a4') },
          { value: 'roll', label: t('payments.receipt.roll') },
        ]}
      />
      <Button loading={busy === 'print'} disabled={busy !== null} onClick={() => void output('print')}>
        {t('payments.receipt.print')}
      </Button>
      <Button
        variant="secondary"
        loading={busy === 'pdf'}
        disabled={busy !== null}
        onClick={() => void output('pdf')}
      >
        {t('payments.receipt.pdf')}
      </Button>
    </div>
  );
}
