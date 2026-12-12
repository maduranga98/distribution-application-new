import { jsPDF } from 'jspdf';
import { loadPdfLogo, type PdfLogo } from './billPdf';
import { pdfText } from './grnPrint';
import { t } from './i18n';
import {
  buildLoadingPrint,
  loadingPdfFileName,
  type LoadingLayout,
  type LoadingPrintContent,
  type LoadingPrintInput,
} from './loadingPrint';

export { loadPdfLogo, type PdfLogo };

const A4 = { width: 210, height: 297, margin: 14 } as const;
const ROLL = { width: 80, margin: 4 } as const;
const INK = 20;
const MUTED = 110;
const RULE = 200;
const ROW = 6;
const LINE = 4.6;

/** Column widths (mm) of the A4 table; the product column (0 = what is left) takes the rest. */
const A4_WIDTHS = [8, 22, 0, 40, 24, 28];

function ink(doc: jsPDF, gray = INK): void {
  doc.setTextColor(gray);
}

function fit(logo: PdfLogo, maxWidth: number, maxHeight: number): { w: number; h: number } {
  const ratio = logo.width / logo.height;
  const w = Math.min(maxWidth, maxHeight * ratio);
  return { w, h: w / ratio };
}

function stamp(doc: jsPDF, text: string, width: number, height: number): void {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(width > 100 ? 64 : 22);
  doc.setTextColor(225);
  doc.text(pdfText(text), width / 2, height / 2, { align: 'center', angle: 35 });
  ink(doc);
}

// ------------------------------------------------------------------------ A4

function drawA4(doc: jsPDF, content: LoadingPrintContent, logo: PdfLogo | null): void {
  const { width, height, margin } = A4;
  const right = width - margin;
  let y = margin;

  // ---- company header (left, with the logo) and the title (right)
  let textX = margin;
  if (logo) {
    const size = fit(logo, 38, 18);
    doc.addImage(logo.dataUrl, 'PNG', margin, y, size.w, size.h);
    textX = margin + size.w + 4;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  ink(doc);
  doc.text(pdfText(content.companyName), textX, y + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  ink(doc, MUTED);
  let headerY = y + 10;
  for (const line of content.companyLines) {
    doc.text(pdfText(line), textX, headerY);
    headerY += LINE;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  ink(doc);
  doc.text(pdfText(content.title).toUpperCase(), right, y + 5, { align: 'right' });
  doc.setFontSize(11);
  doc.text(pdfText(content.number), right, y + 11, { align: 'right' });

  y = Math.max(headerY, y + 14) + 3;
  doc.setDrawColor(RULE);
  doc.line(margin, y, right, y);
  y += 6;

  // ---- facts, two columns
  const half = Math.ceil(content.facts.length / 2);
  const columnX = [margin, margin + (width - 2 * margin) / 2];
  doc.setFontSize(9);
  for (const [index, fact] of content.facts.entries()) {
    const x = columnX[index < half ? 0 : 1] ?? margin;
    const rowY = y + (index % half) * 6;
    doc.setFont('helvetica', 'normal');
    ink(doc, MUTED);
    doc.text(pdfText(fact.label), x, rowY);
    doc.setFont('helvetica', 'bold');
    ink(doc);
    doc.text(pdfText(fact.value), x + 28, rowY);
  }
  y += half * 6 + 4;

  // ---- items table
  const free = width - 2 * margin - A4_WIDTHS.reduce((sum, w) => sum + w, 0);
  const widths = A4_WIDTHS.map((w) => (w === 0 ? free : w));
  const edges = widths.reduce<number[]>(
    (acc, w, index) => {
      acc.push((acc[index] ?? margin) + w);
      return acc;
    },
    [margin],
  );
  const { table } = content;

  const drawCells = (cells: readonly string[], rowY: number, bold: boolean) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(8.5);
    ink(doc);
    cells.forEach((cell, index) => {
      const left = edges[index] ?? margin;
      const w = widths[index] ?? 20;
      const alignRight = table.numeric.includes(index);
      const text = (doc.splitTextToSize(pdfText(cell), w - 2) as string[])[0] ?? '';
      doc.text(text, alignRight ? left + w - 1 : left + 1, rowY, {
        align: alignRight ? 'right' : 'left',
      });
    });
  };
  const drawHeader = () => {
    doc.setFillColor(243, 244, 246);
    doc.rect(margin, y - 4.2, width - 2 * margin, ROW, 'F');
    drawCells(table.headers, y, true);
    y += ROW;
  };

  drawHeader();
  for (const row of table.rows) {
    const nameLines = doc.splitTextToSize(pdfText(row[2] ?? ''), (widths[2] ?? 40) - 2) as string[];
    const height1 = Math.max(ROW, nameLines.length * LINE + 1.4);
    if (y + height1 > height - 80) {
      doc.addPage();
      y = margin + 4;
      drawHeader();
    }
    drawCells(
      row.map((cell, column) => (column === 2 ? '' : cell)),
      y,
      false,
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    nameLines.forEach((line, lineIndex) => {
      doc.text(line, (edges[2] ?? margin) + 1, y + lineIndex * LINE);
    });
    doc.setDrawColor(235);
    doc.line(margin, y + height1 - 3.2, right, y + height1 - 3.2);
    y += height1;
  }
  doc.setDrawColor(RULE);
  doc.line(margin, y - 3, right, y - 3);
  drawCells(table.totals, y + 2, true);
  y += ROW + 6;

  // ---- the vehicle's stock after loading, two columns (left half, then right half of the list)
  if (content.stockRows.length > 0) {
    if (y + LINE * 3 > height - 60) {
      doc.addPage();
      y = margin + 4;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    ink(doc);
    doc.text(pdfText(content.stockHeading), margin, y);
    y += LINE + 1;
    const colWidth = (width - 2 * margin) / 2;
    const perColumn = Math.ceil(content.stockRows.length / 2);
    for (let index = 0; index < perColumn; index += 1) {
      if (y > height - 60) {
        doc.addPage();
        y = margin + 4;
      }
      [content.stockRows[index], content.stockRows[index + perColumn]].forEach((row, column) => {
        if (!row) return;
        const left = margin + column * colWidth;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        ink(doc, MUTED);
        doc.text(
          (doc.splitTextToSize(pdfText(row[0] ?? ''), colWidth - 40) as string[])[0] ?? '',
          left,
          y,
        );
        ink(doc);
        doc.text(pdfText(row[1] ?? ''), left + colWidth - 6, y, { align: 'right' });
      });
      y += LINE;
    }
    y += 3;
  }

  // ---- notes
  for (const note of content.notes) {
    for (const wrapped of doc.splitTextToSize(pdfText(note), width - 2 * margin) as string[]) {
      if (y > height - 60) {
        doc.addPage();
        y = margin + 4;
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      ink(doc, MUTED);
      doc.text(wrapped, margin, y);
      y += LINE;
    }
  }

  // ---- signature area, kept together at the foot of the last page
  const boxHeight = 34;
  if (y > height - margin - boxHeight - 4) {
    doc.addPage();
    y = margin + 4;
  }
  const top = height - margin - boxHeight;
  const gap = 6;
  const boxWidth = (width - 2 * margin - gap * (content.signatures.length - 1)) / content.signatures.length;
  content.signatures.forEach((label, index) => {
    const x = margin + index * (boxWidth + gap);
    doc.setDrawColor(RULE);
    doc.rect(x, top, boxWidth, boxHeight);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    ink(doc);
    doc.text(pdfText(label), x + 2, top + 5);
    doc.setFont('helvetica', 'normal');
    ink(doc, MUTED);
    doc.text(pdfText(t('loading.print.sign.name')), x + 2, top + 19);
    doc.text(pdfText(t('loading.print.sign.signature')), x + 2, top + 26);
    doc.text(pdfText(t('loading.print.sign.date')), x + 2, top + 32);
    doc.line(x + 14, top + 19.5, x + boxWidth - 3, top + 19.5);
    doc.line(x + 20, top + 26.5, x + boxWidth - 3, top + 26.5);
    doc.line(x + 12, top + 32.5, x + boxWidth - 3, top + 32.5);
  });

  // ---- stamp and page numbers on every page
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    if (content.stamp) stamp(doc, content.stamp, width, height);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    ink(doc, MUTED);
    doc.text(pdfText(t('loading.print.page', { page, pages })), right, height - 6, { align: 'right' });
  }
}

// ---------------------------------------------------------------------- roll

/** Draws the compact roll and returns the y it ended at, so the page can be cut to fit. */
function drawRoll(doc: jsPDF, content: LoadingPrintContent, logo: PdfLogo | null): number {
  const { width, margin } = ROLL;
  const right = width - margin;
  const centre = width / 2;
  let y = margin + 3;

  const centred = (text: string, size: number, bold: boolean, gray = INK) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    ink(doc, gray);
    for (const wrapped of doc.splitTextToSize(pdfText(text), width - 2 * margin) as string[]) {
      doc.text(wrapped, centre, y, { align: 'center' });
      y += size * 0.42 + 0.8;
    }
  };
  const pair = (label: string, value: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(7.5);
    ink(doc, bold ? INK : MUTED);
    doc.text(pdfText(label), margin, y);
    ink(doc);
    doc.text(pdfText(value), right, y, { align: 'right' });
    y += 3.6;
  };
  const rule = () => {
    doc.setDrawColor(RULE);
    doc.line(margin, y - 1.4, right, y - 1.4);
    y += 1.6;
  };

  if (logo) {
    const size = fit(logo, 30, 14);
    doc.addImage(logo.dataUrl, 'PNG', centre - size.w / 2, y - 2, size.w, size.h);
    y += size.h + 2;
  }
  centred(content.companyName, 10, true);
  for (const line of content.companyLines) centred(line, 7, false, MUTED);
  y += 1;
  rule();
  centred(`${content.title.toUpperCase()}  ${content.number}`, 8.5, true);
  y += 0.5;
  for (const fact of content.facts) pair(fact.label, fact.value);
  rule();

  for (const row of content.table.rows) {
    // Product on its own line, then "quantity x price" on the left and the value on the right.
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    ink(doc);
    for (const wrapped of doc.splitTextToSize(pdfText(row[2] ?? ''), width - 2 * margin) as string[]) {
      doc.text(wrapped, margin, y);
      y += 3.3;
    }
    doc.setFont('helvetica', 'normal');
    ink(doc, MUTED);
    doc.text(pdfText(`${row[3] ?? ''} x ${row[4] ?? ''}`), margin, y);
    ink(doc);
    doc.text(pdfText(row[5] ?? ''), right, y, { align: 'right' });
    y += 4;
  }
  rule();
  pair(content.table.totals[2] ?? '', content.table.totals[5] ?? '', true);
  rule();

  if (content.stockRows.length > 0) {
    centred(content.stockHeading, 7.5, true);
    for (const row of content.stockRows) pair(row[0] ?? '', row[1] ?? '');
    rule();
  }
  for (const note of content.notes) centred(note, 7, false, MUTED);

  for (const label of content.signatures) {
    y += 7;
    doc.setDrawColor(RULE);
    doc.line(margin + 4, y, right - 4, y);
    y += 3;
    centred(label, 7, false, MUTED);
  }
  return y + margin;
}

// ----------------------------------------------------------------- the file

/** Draws the loading sheet in the chosen layout and returns the document. */
export function buildLoadingPdf(
  input: LoadingPrintInput,
  layout: LoadingLayout,
  logo: PdfLogo | null = null,
): jsPDF {
  const content = buildLoadingPrint(input);
  if (layout === 'a4') {
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    drawA4(doc, content, logo);
    return doc;
  }
  // The roll has no fixed length: draw once on a tall page to measure, then cut it to fit.
  const probe = new jsPDF({ unit: 'mm', format: [ROLL.width, 2000] });
  const length = Math.max(60, Math.ceil(drawRoll(probe, content, logo)));
  const doc = new jsPDF({ unit: 'mm', format: [ROLL.width, length] });
  drawRoll(doc, content, logo);
  if (content.stamp) stamp(doc, content.stamp, ROLL.width, length);
  return doc;
}

/** Saves the PDF to the user's device. */
export function downloadLoadingPdf(
  input: LoadingPrintInput,
  layout: LoadingLayout,
  logo: PdfLogo | null,
): void {
  buildLoadingPdf(input, layout, logo).save(loadingPdfFileName(input.loading));
}

/**
 * Opens the PDF in a new tab with the print dialog. When the browser blocks
 * the tab the file is downloaded instead, so the action never does nothing.
 */
export function printLoadingPdf(
  input: LoadingPrintInput,
  layout: LoadingLayout,
  logo: PdfLogo | null,
): void {
  const doc = buildLoadingPdf(input, layout, logo);
  doc.autoPrint();
  const url = URL.createObjectURL(doc.output('blob'));
  const opened = window.open(url, '_blank');
  if (opened === null) {
    URL.revokeObjectURL(url);
    doc.save(loadingPdfFileName(input.loading));
    return;
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
