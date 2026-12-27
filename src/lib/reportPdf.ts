import { jsPDF } from 'jspdf';
import { formatDateTime } from './dates';
import { pdfText } from './grnPrint';
import { t } from './i18n';
import { isNumeric, textRows, totalCells, type ReportColumn } from './reportTable';

/**
 * A report as a PDF: company and report name, the period and filters, a
 * ruled table that continues over pages with its header repeated, and the
 * totals row. Wide reports (more than six columns) print landscape.
 */

const MARGIN = 12;
const ROW = 5.6;
const INK = 20;
const MUTED = 110;
const RULE = 200;

export type ReportPdfInput<Row> = {
  title: string;
  companyName: string;
  /** "1 Dec 2026 to 11 Dec 2026", or '' for a report as of today. */
  period: string;
  /** Short "Distributor: Kandy" style lines for the filters in force. */
  filterLines: readonly string[];
  columns: readonly ReportColumn<Row>[];
  rows: readonly Row[];
  totalLabel: string;
  generatedAt: Date;
};

export function buildReportPdf<Row>(input: ReportPdfInput<Row>): jsPDF {
  const landscape = input.columns.length > 6;
  const doc = new jsPDF({
    unit: 'mm',
    format: 'a4',
    orientation: landscape ? 'landscape' : 'portrait',
  });
  const width = landscape ? 297 : 210;
  const height = landscape ? 210 : 297;
  const right = width - MARGIN;
  const tableWidth = width - 2 * MARGIN;
  const numeric = input.columns.map((column) => isNumeric(column.kind));
  // Text columns share what the numbers do not need: a number column gets 1 part, text 2.
  const weights = numeric.map((isNum) => (isNum ? 1 : 2));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  const widths = weights.map((w) => (tableWidth * w) / totalWeight);
  const edges = widths.reduce<number[]>(
    (acc, w, index) => {
      acc.push((acc[index] ?? MARGIN) + w);
      return acc;
    },
    [MARGIN],
  );

  const body = textRows(input.columns, input.rows);
  const footer =
    input.rows.length > 0 && input.columns.some((c) => c.total !== undefined)
      ? totalCells(input.columns, input.rows, input.totalLabel)
      : null;

  let y = MARGIN;
  doc.setTextColor(INK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(pdfText(input.title), MARGIN, y + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(MUTED);
  doc.text(pdfText(input.companyName), right, y + 5, { align: 'right' });
  y += 11;
  for (const line of [input.period, ...input.filterLines].filter((text) => text !== '')) {
    doc.text(pdfText(line), MARGIN, y);
    y += 4.4;
  }
  doc.text(
    pdfText(t('reports.pdf.generated', { when: formatDateTime(input.generatedAt) })),
    MARGIN,
    y,
  );
  y += 4;
  doc.setDrawColor(RULE);
  doc.line(MARGIN, y, right, y);
  y += 6;

  const drawRow = (cells: readonly string[], rowY: number, bold: boolean) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(INK);
    cells.forEach((cell, index) => {
      const left = edges[index] ?? MARGIN;
      const w = widths[index] ?? 20;
      const text = (doc.splitTextToSize(pdfText(cell), w - 2) as string[])[0] ?? '';
      doc.text(text, numeric[index] ? left + w - 1 : left + 1, rowY, {
        align: numeric[index] ? 'right' : 'left',
      });
    });
  };
  const drawHeader = () => {
    doc.setFillColor(243, 244, 246);
    doc.rect(MARGIN, y - 4.2, tableWidth, ROW, 'F');
    drawRow(
      input.columns.map((column) => column.header),
      y,
      true,
    );
    y += ROW;
  };

  drawHeader();
  for (const cells of body) {
    if (y + ROW > height - MARGIN) {
      doc.addPage();
      y = MARGIN + 4;
      drawHeader();
    }
    drawRow(cells, y, false);
    doc.setDrawColor(235);
    doc.line(MARGIN, y + 1.6, right, y + 1.6);
    y += ROW;
  }
  if (footer) {
    if (y + ROW > height - MARGIN) {
      doc.addPage();
      y = MARGIN + 4;
    }
    doc.setDrawColor(RULE);
    doc.line(MARGIN, y - 3.6, right, y - 3.6);
    drawRow(footer, y, true);
  }
  return doc;
}

/** Builds the PDF and offers it as a download. */
export function saveReportPdf<Row>(input: ReportPdfInput<Row>, fileName: string): void {
  buildReportPdf(input).save(fileName);
}
