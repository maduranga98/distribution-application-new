import { jsPDF } from 'jspdf';
import {
  companyLines,
  discrepancyLines,
  infoRows,
  pdfFileName,
  pdfText,
  printTable,
  printTitle,
  signatureLabels,
  type PrintInput,
} from './grnPrint';
import { t } from './i18n';

const PAGE = { width: 210, height: 297, margin: 14 } as const;
const INK = 20;
const MUTED = 110;
const RULE = 200;
const SHORT_FILL: [number, number, number] = [254, 243, 199];
const ROW_HEIGHT = 6;
const LINE_HEIGHT = 4.6;

/** Column widths (mm) of the two tables; the product column takes what is left. */
const WIDTHS_GRN = [8, 24, 0, 30, 24, 28];
const WIDTHS_RECEIPT = [8, 20, 0, 26, 26, 22, 20, 24];

function fillWidths(widths: readonly number[]): number[] {
  const fixed = widths.reduce((sum, width) => sum + width, 0);
  const free = PAGE.width - 2 * PAGE.margin - fixed;
  return widths.map((width) => (width === 0 ? free : width));
}

function setInk(doc: jsPDF, gray = INK): void {
  doc.setTextColor(gray);
}

/** Draws the GRN (or its receipt copy) on A4 pages and returns the document. */
export function buildGrnPdf(input: PrintInput): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const { grn, kind, company } = input;
  let y = PAGE.margin;

  // ---- company header (left) and document title (right)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  setInk(doc);
  doc.text(pdfText(company.name), PAGE.margin, y + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  setInk(doc, MUTED);
  let headerY = y + 10;
  for (const line of companyLines(company)) {
    doc.text(pdfText(line), PAGE.margin, headerY);
    headerY += LINE_HEIGHT;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  setInk(doc);
  doc.text(pdfText(printTitle(kind)).toUpperCase(), PAGE.width - PAGE.margin, y + 5, {
    align: 'right',
  });
  doc.setFontSize(11);
  doc.text(pdfText(grn.grnNo || t('grn.print.draftNumber')), PAGE.width - PAGE.margin, y + 11, {
    align: 'right',
  });

  y = Math.max(headerY, y + 14) + 3;
  doc.setDrawColor(RULE);
  doc.line(PAGE.margin, y, PAGE.width - PAGE.margin, y);
  y += 6;

  // ---- facts, two columns
  const facts = infoRows(input);
  const half = Math.ceil(facts.length / 2);
  const columnX = [PAGE.margin, PAGE.margin + (PAGE.width - 2 * PAGE.margin) / 2];
  doc.setFontSize(9);
  for (const [index, fact] of facts.entries()) {
    const x = columnX[index < half ? 0 : 1] ?? PAGE.margin;
    const rowY = y + (index % half) * 6;
    doc.setFont('helvetica', 'normal');
    setInk(doc, MUTED);
    doc.text(pdfText(fact.label), x, rowY);
    doc.setFont('helvetica', 'bold');
    setInk(doc);
    doc.text(pdfText(fact.value), x + 28, rowY);
  }
  y += half * 6 + 4;

  // ---- items table
  const table = printTable(input);
  const widths = fillWidths(kind === 'receipt' ? WIDTHS_RECEIPT : WIDTHS_GRN);
  const edges = widths.reduce<number[]>(
    (acc, width, index) => {
      acc.push((acc[index] ?? PAGE.margin) + width);
      return acc;
    },
    [PAGE.margin],
  );

  const drawCells = (cells: readonly string[], rowY: number, bold: boolean) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(8.5);
    setInk(doc);
    cells.forEach((cell, index) => {
      const left = edges[index] ?? PAGE.margin;
      const width = widths[index] ?? 20;
      const right = table.numeric.includes(index);
      const text = doc.splitTextToSize(pdfText(cell), width - 2)[0] ?? '';
      doc.text(text, right ? left + width - 1 : left + 1, rowY, {
        align: right ? 'right' : 'left',
      });
    });
  };

  const drawHeader = () => {
    doc.setFillColor(243, 244, 246);
    doc.rect(PAGE.margin, y - 4.2, PAGE.width - 2 * PAGE.margin, ROW_HEIGHT, 'F');
    drawCells(table.headers, y, true);
    y += ROW_HEIGHT;
  };

  drawHeader();
  for (const [index, row] of table.rows.entries()) {
    const nameLines = doc.splitTextToSize(pdfText(row[2] ?? ''), (widths[2] ?? 40) - 2);
    const height = Math.max(ROW_HEIGHT, nameLines.length * LINE_HEIGHT + 1.4);
    if (y + height > PAGE.height - 70) {
      doc.addPage();
      y = PAGE.margin + 4;
      drawHeader();
    }
    if (table.shortRows.includes(index)) {
      doc.setFillColor(...SHORT_FILL);
      doc.rect(PAGE.margin, y - 4.2, PAGE.width - 2 * PAGE.margin, height, 'F');
    }
    drawCells(
      row.map((cell, column) => (column === 2 ? '' : cell)),
      y,
      false,
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    nameLines.forEach((line: string, lineIndex: number) => {
      doc.text(line, (edges[2] ?? PAGE.margin) + 1, y + lineIndex * LINE_HEIGHT);
    });
    doc.setDrawColor(235);
    doc.line(PAGE.margin, y + height - 3.2, PAGE.width - PAGE.margin, y + height - 3.2);
    y += height;
  }
  doc.setDrawColor(RULE);
  doc.line(PAGE.margin, y - 3, PAGE.width - PAGE.margin, y - 3);
  drawCells(table.totals, y + 2, true);
  y += ROW_HEIGHT + 4;

  // ---- notes, discrepancy, footer text
  const writeBlock = (heading: string, lines: readonly string[]) => {
    if (lines.length === 0) return;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    setInk(doc);
    doc.text(pdfText(heading), PAGE.margin, y);
    y += LINE_HEIGHT + 0.6;
    doc.setFont('helvetica', 'normal');
    setInk(doc, MUTED);
    for (const line of lines) {
      for (const wrapped of doc.splitTextToSize(
        pdfText(line),
        PAGE.width - 2 * PAGE.margin,
      ) as string[]) {
        if (y > PAGE.height - 60) {
          doc.addPage();
          y = PAGE.margin + 4;
        }
        doc.text(wrapped, PAGE.margin, y);
        y += LINE_HEIGHT;
      }
    }
    y += 2;
  };

  if (kind === 'receipt') {
    writeBlock(t('grn.print.discrepancy'), discrepancyLines(grn));
  }
  writeBlock(t('grn.print.notes'), grn.notes === '' ? [] : [grn.notes]);
  writeBlock('', input.footer ? [input.footer] : []);

  // ---- signature area, kept together at the foot of the last page
  const labels = signatureLabels(kind);
  const boxHeight = 34;
  if (y > PAGE.height - PAGE.margin - boxHeight - 4) {
    doc.addPage();
    y = PAGE.margin + 4;
  }
  const top = PAGE.height - PAGE.margin - boxHeight;
  const gap = 6;
  const boxWidth = (PAGE.width - 2 * PAGE.margin - gap * (labels.length - 1)) / labels.length;
  labels.forEach((label, index) => {
    const x = PAGE.margin + index * (boxWidth + gap);
    doc.setDrawColor(RULE);
    doc.rect(x, top, boxWidth, boxHeight);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    setInk(doc);
    doc.text(pdfText(label), x + 2, top + 5);
    doc.setFont('helvetica', 'normal');
    setInk(doc, MUTED);
    doc.text(pdfText(t('grn.print.sign.name')), x + 2, top + 19);
    doc.text(pdfText(t('grn.print.sign.signature')), x + 2, top + 26);
    doc.text(pdfText(t('grn.print.sign.date')), x + 2, top + 32);
    doc.setDrawColor(RULE);
    doc.line(x + 14, top + 19.5, x + boxWidth - 3, top + 19.5);
    doc.line(x + 20, top + 26.5, x + boxWidth - 3, top + 26.5);
    doc.line(x + 12, top + 32.5, x + boxWidth - 3, top + 32.5);
  });

  // ---- page numbers
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    setInk(doc, MUTED);
    doc.text(
      pdfText(t('grn.print.page', { page, pages })),
      PAGE.width - PAGE.margin,
      PAGE.height - 6,
      { align: 'right' },
    );
  }
  return doc;
}

/** Saves the PDF to the user's device. */
export function downloadGrnPdf(input: PrintInput): void {
  buildGrnPdf(input).save(pdfFileName(input));
}

/**
 * Opens the PDF in a new tab with the print dialog. When the browser blocks
 * the new tab the file is downloaded instead, so the action never does nothing.
 */
export function printGrnPdf(input: PrintInput): void {
  const doc = buildGrnPdf(input);
  doc.autoPrint();
  const url = URL.createObjectURL(doc.output('blob'));
  const opened = window.open(url, '_blank');
  if (opened === null) {
    URL.revokeObjectURL(url);
    doc.save(pdfFileName(input));
    return;
  }
  // The new tab needs the URL until it has loaded it.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
