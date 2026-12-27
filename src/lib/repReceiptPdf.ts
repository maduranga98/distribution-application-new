/** The 80 mm invoice a rep hands to a shop. */

import { jsPDF } from 'jspdf';
import { formatDate } from './dates';
import { pdfText } from './grnPrint';
import { t } from './i18n';
import { formatLkr } from './money';

export type RepReceipt = {
  number: string;
  date: string;
  isReturn: boolean;
  companyName: string;
  companyLines: string[];
  shopName: string;
  repName: string;
  lines: {
    name: string;
    qty: number;
    unitPrice: number;
    lineDiscount: number;
    lineTotal: number;
  }[];
  total: number;
  paymentLabel: string;
  footer: string;
};

const WIDTH = 80;
const MARGIN = 4;

export function buildRepReceipt(receipt: RepReceipt): jsPDF {
  const height = 90 + receipt.lines.length * 11 + receipt.companyLines.length * 4;
  const doc = new jsPDF({ unit: 'mm', format: [WIDTH, Math.max(110, height)] });
  let y = 8;
  const centred = (text: string, size: number, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    for (const line of doc.splitTextToSize(pdfText(text), WIDTH - 2 * MARGIN) as string[]) {
      doc.text(line, WIDTH / 2, y, { align: 'center' });
      y += size * 0.45 + 0.8;
    }
  };
  const pair = (left: string, right: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 10 : 8.5);
    doc.text(pdfText(left), MARGIN, y);
    doc.text(pdfText(right), WIDTH - MARGIN, y, { align: 'right' });
    y += 4.4;
  };
  const rule = () => {
    doc.setDrawColor(180);
    doc.line(MARGIN, y - 2, WIDTH - MARGIN, y - 2);
    y += 2;
  };

  centred(receipt.companyName, 11, true);
  receipt.companyLines.forEach((line) => centred(line, 7.5));
  y += 2;
  centred(t(receipt.isReturn ? 'repApp.receipt.return' : 'repApp.receipt.bill'), 10, true);
  pair(receipt.number, formatDate(receipt.date));
  centred(receipt.shopName, 9, true);
  rule();
  for (const line of receipt.lines) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(
      (doc.splitTextToSize(pdfText(line.name), WIDTH - 2 * MARGIN) as string[])[0] ?? '',
      MARGIN,
      y,
    );
    y += 4;
    pair(`${line.qty} x ${formatLkr(line.unitPrice)}`, formatLkr(line.lineTotal));
    if (line.lineDiscount > 0) {
      pair(t('repApp.receipt.discount'), `-${formatLkr(line.lineDiscount)}`);
    }
  }
  rule();
  pair(t('repApp.bill.total'), formatLkr(receipt.total), true);
  if (receipt.paymentLabel) pair(t('repApp.bill.payment'), receipt.paymentLabel);
  y += 3;
  centred(t('repApp.receipt.rep', { name: receipt.repName }), 7.5);
  if (receipt.footer) centred(receipt.footer, 7.5);
  return doc;
}
