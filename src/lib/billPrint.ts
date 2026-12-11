/**
 * What a printed bill says, as plain data. The jsPDF drawing is in
 * billPdf.ts; keeping the content here makes it testable without a PDF.
 */

import { billBalance, billPaid, type Bill } from './bills';
import { formatDate } from './dates';
import { companyLines, type PrintCompany } from './grnPrint';
import { t } from './i18n';
import { formatLkr } from './money';

export type { PrintCompany } from './grnPrint';

/** 'a4': the full page. 'receipt': a narrow, compact roll for a thermal printer. */
export type BillLayout = 'a4' | 'receipt';

export type BillBank = {
  bankName: string;
  bankBranch: string;
  bankAccountName: string;
  bankAccountNo: string;
};

export type BillParty = { name: string; address: string; phone: string; vatNumber: string };

export type BillPrintInput = {
  bill: Bill;
  company: PrintCompany;
  bank: BillBank;
  distributor: BillParty;
  /** The company's invoice footer text. */
  footer: string;
};

export type InfoRow = { label: string; value: string };

export type TotalsRow = { label: string; value: string; strong?: boolean };

export type BillTable = {
  headers: string[];
  rows: string[][];
  /** Indexes of the columns to right-align. */
  numeric: number[];
};

export type BillPrintContent = {
  title: string;
  billNo: string;
  /** 'CANCELLED' for a cancelled bill, else null. Drawn faintly across the page. */
  stamp: string | null;
  companyName: string;
  companyLines: string[];
  facts: InfoRow[];
  partyHeading: string;
  partyLines: string[];
  table: BillTable;
  totals: TotalsRow[];
  terms: string[];
  bank: string[];
  notes: string[];
  signatures: string[];
};

export function billPdfFileName(bill: Pick<Bill, 'billNo'>): string {
  return `${bill.billNo.replace(/[^A-Za-z0-9_-]+/g, '_')}.pdf`;
}

function bankLines(bank: BillBank): string[] {
  return [
    bank.bankName,
    bank.bankBranch ? t('bills.print.bankBranch', { branch: bank.bankBranch }) : '',
    bank.bankAccountName ? t('bills.print.accountName', { name: bank.bankAccountName }) : '',
    bank.bankAccountNo ? t('bills.print.accountNo', { number: bank.bankAccountNo }) : '',
  ].filter((line) => line !== '');
}

function partyLines(party: BillParty): string[] {
  return [
    party.name,
    party.address,
    party.phone,
    party.vatNumber ? t('bills.print.vatNo', { number: party.vatNumber }) : '',
  ].filter((line) => line !== '');
}

/**
 * The totals breakdown of a bill: subtotal, trade discount, the amount VAT is
 * charged on, VAT at the bill's own rate and the total, then what has been paid
 * and what is still owed. Shown on the bill screen and printed on the PDF.
 */
export function billTotalRows(bill: Bill): TotalsRow[] {
  const { totals } = bill;
  const rows: TotalsRow[] = [
    { label: t('bills.print.subtotal'), value: formatLkr(totals.subtotal) },
  ];
  if (totals.tradeDiscount > 0) {
    rows.push({
      label: t('bills.print.tradeDiscount', { percent: bill.tradeDiscountPercent }),
      value: `-${formatLkr(totals.tradeDiscount)}`,
    });
  }
  rows.push(
    { label: t('bills.print.vatable'), value: formatLkr(totals.vatableAmount) },
    { label: t('bills.print.vat', { rate: bill.vatRate }), value: formatLkr(totals.vat) },
    { label: t('bills.print.total'), value: formatLkr(totals.total), strong: true },
  );
  const paid = billPaid(bill);
  if (bill.status !== 'cancelled' && paid > 0) {
    rows.push(
      { label: t('bills.print.paid'), value: formatLkr(paid) },
      { label: t('bills.print.balanceDue'), value: formatLkr(billBalance(bill)), strong: true },
    );
  }
  return rows;
}

export function buildBillPrint(input: BillPrintInput): BillPrintContent {
  const { bill, company, bank, distributor } = input;
  const facts: InfoRow[] = [
    { label: t('bills.print.number'), value: bill.billNo },
    { label: t('bills.print.date'), value: bill.issueDate ? formatDate(bill.issueDate) : '-' },
    { label: t('bills.print.due'), value: bill.dueDate ? formatDate(bill.dueDate) : '-' },
    {
      label: t('bills.print.terms'),
      value: t('bills.print.termsDays', { count: bill.paymentTermsDays }),
    },
  ];
  if (bill.orderNo) facts.push({ label: t('bills.print.order'), value: bill.orderNo });

  const rows = bill.items.map((item, index) => [
    String(index + 1),
    item.code,
    item.name,
    String(item.qty),
    formatLkr(item.unitPrice),
    item.lineDiscount > 0 ? formatLkr(item.lineDiscount) : '-',
    formatLkr(item.lineTotal),
    item.vatApplicable ? t('bills.print.yes') : t('bills.print.no'),
  ]);

  return {
    title: t('bills.print.title'),
    billNo: bill.billNo,
    stamp: bill.status === 'cancelled' ? t('bills.print.cancelled') : null,
    companyName: company.name,
    companyLines: companyLines(company),
    facts,
    partyHeading: t('bills.print.billTo'),
    partyLines: partyLines({ ...distributor, name: distributor.name || bill.distributorName }),
    table: {
      headers: [
        '#',
        t('bills.print.col.code'),
        t('bills.print.col.item'),
        t('bills.print.col.qty'),
        t('bills.print.col.unitPrice'),
        t('bills.print.col.discount'),
        t('bills.print.col.amount'),
        t('bills.print.col.vat'),
      ],
      rows,
      numeric: [3, 4, 5, 6],
    },
    totals: billTotalRows(bill),
    terms: [
      t('bills.print.payBy', {
        date: bill.dueDate ? formatDate(bill.dueDate) : '-',
        count: bill.paymentTermsDays,
      }),
    ],
    bank: bankLines(bank),
    notes: [bill.note, input.footer].filter((line) => line.trim() !== ''),
    signatures: [t('bills.print.sign.preparedBy'), t('bills.print.sign.receivedBy')],
  };
}
