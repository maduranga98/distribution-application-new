/**
 * What a cheque deposit slip says, as plain data. The jsPDF drawing is in
 * depositPdf.ts; keeping the content here makes it testable without a PDF.
 */

import {
  bankLabel,
  slipDate,
  slipRows,
  slipTotal,
  type ChequeDeposit,
  type SlipRow,
} from './cheques';
import { companyLines, type PrintCompany } from './grnPrint';
import { t } from './i18n';
import { formatLkr } from './money';
import type { Payment } from './payments';

export type DepositInput = {
  deposit: ChequeDeposit;
  company: PrintCompany;
  /** The distributor the cheques belong to, or '' in direct mode. */
  distributorName: string;
  payments: readonly Payment[];
  nameOf: (payment: Payment) => string;
};

export type DepositContent = {
  companyName: string;
  companyLines: string[];
  title: string;
  depositNo: string;
  facts: { label: string; value: string }[];
  headers: string[];
  rows: string[][];
  numeric: number[];
  totalLabel: string;
  total: string;
  count: string;
  signatures: string[];
};

export function buildDeposit(input: DepositInput): DepositContent {
  const { deposit } = input;
  const rows: SlipRow[] = slipRows(input.payments, input.nameOf);
  const facts = [
    { label: t('deposit.print.bank'), value: bankLabel(deposit) },
    { label: t('deposit.print.date'), value: slipDate(deposit.date) },
  ];
  if (input.distributorName !== '') {
    facts.push({ label: t('deposit.print.distributor'), value: input.distributorName });
  }
  return {
    companyName: input.company.name,
    companyLines: companyLines(input.company),
    title: t('deposit.print.title'),
    depositNo: deposit.depositNo,
    facts,
    headers: [
      t('deposit.col.no'),
      t('deposit.col.chequeNo'),
      t('deposit.col.drawer'),
      t('deposit.col.chequeDate'),
      t('deposit.col.amount'),
    ],
    rows: rows.map((row, index) => [
      String(index + 1),
      row.chequeNo,
      row.drawer,
      slipDate(row.chequeDate),
      formatLkr(row.amount),
    ]),
    numeric: [0, 4],
    totalLabel: t('deposit.print.total'),
    total: formatLkr(slipTotal(rows)),
    count: t('deposit.print.count', { count: rows.length }),
    signatures: [t('deposit.sign.preparedBy'), t('deposit.sign.bank')],
  };
}
