import { useParams, useNavigate } from 'react-router-dom';
import { formatDate } from '../../../src/lib/dates';
import { companyLines } from '../../../src/lib/grnPrint';
import { t } from '../../../src/lib/i18n';
import { formatLkr } from '../../../src/lib/money';
import { openPdfForPrint } from '../../../src/lib/pdfOpen';
import { buildRepReceipt, type RepReceipt } from '../../../src/lib/repReceiptPdf';
import { Button } from '../../../src/ui/Button';
import { EmptyState } from '../../../src/ui/EmptyState';
import { useRep } from '../context';
import { Header, List } from '../ui/kit';

/** Hands the PDF to the phone's share sheet (printer apps live there), else opens it. */
async function shareReceipt(receipt: RepReceipt): Promise<void> {
  const pdf = buildRepReceipt(receipt);
  const name = `${receipt.number}.pdf`;
  const file = new File([pdf.output('blob')], name, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: receipt.number });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }
  }
  openPdfForPrint(pdf, name);
}

export default function Receipt() {
  const { billId } = useParams();
  const { rep, data } = useRep();
  const navigate = useNavigate();
  const sale = data.sales.find((s) => s.id === billId);
  if (!sale) {
    return (
      <>
        <Header title={billId ?? ''} back />
        <EmptyState title={t('repApp.receipt.notFound')} />
      </>
    );
  }
  const { name, settings } = data.company;
  const payment = data.payments.find((p) => p.allocations.some((a) => a.invoiceId === sale.id));
  const paymentLabel =
    sale.type === 'return'
      ? ''
      : sale.paymentType === 'cash'
        ? t('repApp.bill.mode.cash')
        : payment
          ? `${t(`repApp.bill.mode.${payment.method}`)} ${formatLkr(payment.amount)}`
          : t('repApp.bill.mode.credit');

  const receipt: RepReceipt = {
    number: sale.number,
    date: sale.date,
    isReturn: sale.type === 'return',
    companyName: name,
    companyLines: companyLines({ name, ...settings }),
    shopName: sale.customerName,
    repName: rep.name,
    lines: sale.lines,
    total: sale.total,
    paymentLabel,
    footer: settings.invoiceFooter,
  };

  return (
    <div className="flex flex-col gap-3">
      <Header title={sale.number} />
      <p className="text-sm text-neutral-500">
        {sale.customerName} · {formatDate(sale.date)}
        {paymentLabel && ` · ${paymentLabel}`}
      </p>
      <List>
        {sale.lines.map((line) => (
          <li key={line.productId} className="flex justify-between gap-3 px-3 py-3 text-sm">
            <span>
              {line.name}
              <span className="block text-neutral-500">
                {line.qty} × {formatLkr(line.unitPrice)}
                {line.lineDiscount > 0 && ` − ${formatLkr(line.lineDiscount)}`}
              </span>
            </span>
            <span className="shrink-0 font-medium">{formatLkr(line.lineTotal)}</span>
          </li>
        ))}
      </List>
      <p className="flex justify-between text-lg font-semibold">
        <span>{t('repApp.bill.total')}</span>
        <span>{formatLkr(sale.total)}</span>
      </p>
      <Button className="h-12" onClick={() => void shareReceipt(receipt)}>
        {t('repApp.receipt.print')}
      </Button>
      <Button
        variant="secondary"
        onClick={() => navigate(`/shops/${sale.customerId}`, { replace: true })}
      >
        {t('repApp.receipt.done')}
      </Button>
    </div>
  );
}
