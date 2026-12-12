/**
 * What a payment receipt says, as plain data. The jsPDF drawing is in
 * receiptPdf.ts; keeping the content here makes it testable without a PDF.
 */

import { formatDate } from './dates';
import { companyLines, type PrintCompany, type PrintParty } from './grnPrint';
import { t } from './i18n';
import { formatLkr } from './money';
import { METHOD_KEYS, STATUS_KEYS, paymentDate, type Payment } from './payments';

export type ReceiptLayout = 'a4' | 'roll';

/** One bill the payment was put against, with its number. */
export type ReceiptAllocation = { number: string; amount: number };

export type ReceiptInput = {
  payment: Payment;
  company: PrintCompany;
  /** The distributor (or shop) that paid. */
  party: PrintParty;
  /** Bills the payment paid off, as applied by the payment function. */
  allocations: readonly ReceiptAllocation[];
  footer?: string;
};

export type ReceiptFact = { label: string; value: string };

export type ReceiptContent = {
  companyName: string;
  companyLines: string[];
  title: string;
  receiptNo: string;
  facts: ReceiptFact[];
  partyHeading: string;
  partyLines: string[];
  allocationHeaders: string[];
  allocationRows: string[][];
  /** The amount paid, formatted. */
  amount: string;
  /** Left on the party's account after the bills, formatted, or '' when nothing is. */
  onAccount: string;
  note: string;
  footer: string;
  signatures: string[];
  /** A stamp over the receipt when it no longer counts, or ''. */
  stamp: string;
};

export function buildReceipt(input: ReceiptInput): ReceiptContent {
  const { payment, party } = input;
  const facts: ReceiptFact[] = [
    { label: t('receipt.date'), value: paymentDate(payment) === '' ? '—' : formatDate(paymentDate(payment)) },
    { label: t('receipt.method'), value: t(METHOD_KEYS[payment.method]) },
  ];
  if (payment.method === 'cheque') {
    facts.push({ label: t('receipt.chequeNo'), value: payment.chequeNo });
    if (payment.bank) facts.push({ label: t('receipt.bank'), value: payment.bank });
    if (payment.chequeDate) {
      facts.push({
        label: t('receipt.chequeDate'),
        value:
          formatDate(payment.chequeDate) + (payment.postDated ? ` (${t('receipt.postDated')})` : ''),
      });
    }
  } else if (payment.reference) {
    facts.push({ label: t('receipt.reference'), value: payment.reference });
  }
  facts.push({ label: t('receipt.status'), value: t(STATUS_KEYS[payment.status]) });

  const applied = input.allocations.reduce((total, row) => total + row.amount, 0);
  const left = payment.amount - applied;
  const stamp =
    payment.status === 'bounced'
      ? t('receipt.stamp.bounced')
      : payment.status === 'cancelled'
        ? t('receipt.stamp.cancelled')
        : '';

  return {
    companyName: input.company.name,
    companyLines: companyLines(input.company),
    title: t('receipt.title'),
    receiptNo: payment.receiptNo || t('receipt.pending'),
    facts,
    partyHeading: t('receipt.receivedFrom'),
    partyLines: [party.name, party.address, party.phone].filter((line) => line !== ''),
    allocationHeaders: [t('receipt.col.bill'), t('receipt.col.amount')],
    allocationRows: input.allocations.map((row) => [row.number, formatLkr(row.amount)]),
    amount: formatLkr(payment.amount),
    onAccount: left > 0 ? formatLkr(left) : '',
    note: payment.note,
    footer: input.footer ?? '',
    signatures: [t('receipt.sign.receivedBy'), t('receipt.sign.paidBy')],
    stamp,
  };
}

export function receiptFileName(payment: Pick<Payment, 'id' | 'receiptNo'>): string {
  return `${payment.receiptNo || `receipt-${payment.id}`}.pdf`;
}
