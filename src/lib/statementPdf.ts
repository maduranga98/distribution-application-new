import { jsPDF } from 'jspdf';
import type { PdfLogo } from './billPdf';
import { formatDate } from './dates';
import { companyLines, pdfText, type PrintCompany } from './grnPrint';
import { t } from './i18n';
import { formatLkr } from './money';
import type { PartyType } from './financeSources';
import { MOVEMENT_KEYS, type Statement } from './statement';

const PAGE = { width: 210, height: 297, margin: 14 } as const;
const INK = 20;
const MUTED = 110;
const RULE = 200;
const ROW = 5.6;
/** Column widths (mm): date, type, number, details (the rest), debit, credit, balance. */
const WIDTHS = [22, 26, 28, 0, 26, 26, 28];

export type StatementPrintInput = {
  statement: Statement;
  partyType: PartyType;
  partyName: string;
  partyCode: string;
  company: PrintCompany;
};

export function statementFileName(input: StatementPrintInput): string {
  const code = (input.partyCode || input.partyName).replace(/[^A-Za-z0-9-]+/g, '-');
  return `statement-${code}-${input.statement.from}-${input.statement.to}.pdf`;
}

function ink(doc: jsPDF, gray = INK): void {
  doc.setTextColor(gray);
}

export function buildStatementPdf(input: StatementPrintInput, logo: PdfLogo | null): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const { width, height, margin } = PAGE;
  const right = width - margin;
  const { statement } = input;
  const fixed = WIDTHS.reduce((sum, w) => sum + w, 0);
  const widths = WIDTHS.map((w) => (w === 0 ? width - 2 * margin - fixed : w));
  const edges = widths.reduce<number[]>(
    (acc, w, index) => {
      acc.push((acc[index] ?? margin) + w);
      return acc;
    },
    [margin],
  );
  const numeric = [4, 5, 6];
  let y = margin;

  const cells = (row: readonly string[], rowY: number, bold: boolean) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(8.5);
    ink(doc);
    row.forEach((cell, index) => {
      const left = edges[index] ?? margin;
      const w = widths[index] ?? 20;
      const text = (doc.splitTextToSize(pdfText(cell), w - 2) as string[])[0] ?? '';
      doc.text(text, numeric.includes(index) ? left + w - 1 : left + 1, rowY, {
        align: numeric.includes(index) ? 'right' : 'left',
      });
    });
  };
  const header = () => {
    doc.setFillColor(243, 244, 246);
    doc.rect(margin, y - 4.2, width - 2 * margin, ROW, 'F');
    cells(
      [
        t('statement.col.date'),
        t('statement.col.type'),
        t('statement.col.number'),
        t('statement.col.details'),
        t('statement.col.debit'),
        t('statement.col.credit'),
        t('statement.col.balance'),
      ],
      y,
      true,
    );
    y += ROW;
  };

  let textX = margin;
  if (logo) {
    const ratio = logo.width / logo.height;
    const w = Math.min(38, 18 * ratio);
    doc.addImage(logo.dataUrl, 'PNG', margin, y, w, w / ratio);
    textX = margin + w + 4;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  ink(doc);
  doc.text(pdfText(input.company.name), textX, y + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  ink(doc, MUTED);
  let headerY = y + 10;
  for (const line of companyLines(input.company)) {
    doc.text(pdfText(line), textX, headerY);
    headerY += 4.6;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  ink(doc);
  doc.text(pdfText(t('statement.title')).toUpperCase(), right, y + 5, { align: 'right' });
  y = Math.max(headerY, y + (logo ? 20 : 14)) + 3;
  doc.setDrawColor(RULE);
  doc.line(margin, y, right, y);
  y += 6;

  doc.setFontSize(9);
  const fact = (label: string, value: string, atY: number, x: number) => {
    doc.setFont('helvetica', 'normal');
    ink(doc, MUTED);
    doc.text(pdfText(label), x, atY);
    doc.setFont('helvetica', 'bold');
    ink(doc);
    doc.text(pdfText(value), x + 30, atY);
  };
  const partyLabel = t(input.partyType === 'distributor' ? 'statement.distributor' : 'statement.customer');
  fact(partyLabel, input.partyName, y, margin);
  fact(t('statement.code'), input.partyCode, y + 6, margin);
  fact(
    t('statement.period'),
    `${formatDate(statement.from)} – ${formatDate(statement.to)}`,
    y,
    margin + 100,
  );
  y += 16;

  header();
  const line = (row: string[], bold = false) => {
    if (y > height - margin - 14) {
      doc.addPage();
      y = margin + 4;
      header();
    }
    cells(row, y, bold);
    y += ROW;
  };
  line(['', t('statement.opening'), '', '', '', '', formatLkr(statement.opening)], true);
  for (const item of statement.lines) {
    line([
      item.date === '' ? '—' : formatDate(item.date),
      t(MOVEMENT_KEYS[item.kind]),
      item.number,
      item.text,
      item.debit ? formatLkr(item.debit) : '',
      item.credit ? formatLkr(item.credit) : '',
      formatLkr(item.balance),
    ]);
  }
  doc.setDrawColor(RULE);
  doc.line(margin, y - 3.6, right, y - 3.6);
  y += 1;
  line(
    [
      '',
      t('statement.closing'),
      '',
      '',
      formatLkr(statement.debits),
      formatLkr(statement.credits),
      formatLkr(statement.closing),
    ],
    true,
  );

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    ink(doc, MUTED);
    doc.text(`${page} / ${pages}`, right, height - 6, { align: 'right' });
  }
  return doc;
}

export function downloadStatementPdf(input: StatementPrintInput, logo: PdfLogo | null): void {
  buildStatementPdf(input, logo).save(statementFileName(input));
}

/** Opens the statement with the print dialog; downloads it when the browser blocks the tab. */
export function printStatementPdf(input: StatementPrintInput, logo: PdfLogo | null): void {
  const doc = buildStatementPdf(input, logo);
  doc.autoPrint();
  const url = URL.createObjectURL(doc.output('blob'));
  const opened = window.open(url, '_blank');
  if (opened === null) {
    URL.revokeObjectURL(url);
    doc.save(statementFileName(input));
    return;
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
