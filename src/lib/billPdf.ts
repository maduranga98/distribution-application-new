import { jsPDF } from 'jspdf';
import {
  billPdfFileName,
  buildBillPrint,
  type BillLayout,
  type BillPrintContent,
  type BillPrintInput,
} from './billPrint';
import { pdfText } from './grnPrint';
import { t } from './i18n';

/** A logo ready to draw: a PNG data URL and its size in pixels. */
export type PdfLogo = { dataUrl: string; width: number; height: number };

const A4 = { width: 210, height: 297, margin: 14 } as const;
const RECEIPT = { width: 80, margin: 4 } as const;
const INK = 20;
const MUTED = 110;
const RULE = 200;
const LINE = 4.6;
const ROW = 6;

/** Column widths (mm) of the A4 table; the item column (0) takes what is left. */
const A4_WIDTHS = [8, 20, 0, 14, 26, 22, 28, 12];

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

function drawA4(doc: jsPDF, content: BillPrintContent, logo: PdfLogo | null): void {
  const { width, height, margin } = A4;
  const right = width - margin;
  let y = margin;

  // Company header (left, with the logo) and the title (right).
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
  doc.text(pdfText(content.billNo), right, y + 11, { align: 'right' });

  y = Math.max(headerY, y + (logo ? 20 : 14)) + 3;
  doc.setDrawColor(RULE);
  doc.line(margin, y, right, y);
  y += 6;

  // Facts (left) and the distributor (right).
  const half = (width - 2 * margin) / 2;
  doc.setFontSize(9);
  content.facts.forEach((fact, index) => {
    const rowY = y + index * 6;
    doc.setFont('helvetica', 'normal');
    ink(doc, MUTED);
    doc.text(pdfText(fact.label), margin, rowY);
    doc.setFont('helvetica', 'bold');
    ink(doc);
    doc.text(pdfText(fact.value), margin + 32, rowY);
  });
  doc.setFont('helvetica', 'normal');
  ink(doc, MUTED);
  doc.text(pdfText(content.partyHeading), margin + half, y);
  let partyY = y + 6;
  content.partyLines.forEach((line, index) => {
    doc.setFont('helvetica', index === 0 ? 'bold' : 'normal');
    ink(doc, index === 0 ? INK : MUTED);
    for (const wrapped of doc.splitTextToSize(pdfText(line), half) as string[]) {
      doc.text(wrapped, margin + half, partyY);
      partyY += LINE;
    }
  });
  y = Math.max(y + content.facts.length * 6, partyY) + 4;

  // Items table.
  const fixed = A4_WIDTHS.reduce((sum, w) => sum + w, 0);
  const widths = A4_WIDTHS.map((w) => (w === 0 ? width - 2 * margin - fixed : w));
  const edges = widths.reduce<number[]>(
    (acc, w, index) => {
      acc.push((acc[index] ?? margin) + w);
      return acc;
    },
    [margin],
  );
  const { table } = content;
  const cells = (row: readonly string[], rowY: number, bold: boolean, skip = -1) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(8.5);
    ink(doc);
    row.forEach((cell, index) => {
      if (index === skip) return;
      const left = edges[index] ?? margin;
      const w = widths[index] ?? 20;
      const numeric = table.numeric.includes(index);
      const text = (doc.splitTextToSize(pdfText(cell), w - 2) as string[])[0] ?? '';
      doc.text(text, numeric ? left + w - 1 : left + 1, rowY, {
        align: numeric ? 'right' : 'left',
      });
    });
  };
  const header = () => {
    doc.setFillColor(243, 244, 246);
    doc.rect(margin, y - 4.2, width - 2 * margin, ROW, 'F');
    cells(table.headers, y, true);
    y += ROW;
  };
  header();
  for (const row of table.rows) {
    const nameLines = doc.splitTextToSize(pdfText(row[2] ?? ''), (widths[2] ?? 40) - 2) as string[];
    const rowHeight = Math.max(ROW, nameLines.length * LINE + 1.4);
    if (y + rowHeight > height - 90) {
      doc.addPage();
      y = margin + 4;
      header();
    }
    cells(row, y, false, 2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    nameLines.forEach((line, index) => doc.text(line, (edges[2] ?? margin) + 1, y + index * LINE));
    doc.setDrawColor(235);
    doc.line(margin, y + rowHeight - 3.2, right, y + rowHeight - 3.2);
    y += rowHeight;
  }
  y += 2;

  // Totals, right aligned.
  const labelX = right - 78;
  for (const row of content.totals) {
    if (y > height - 70) {
      doc.addPage();
      y = margin + 4;
    }
    doc.setFont('helvetica', row.strong ? 'bold' : 'normal');
    doc.setFontSize(row.strong ? 10.5 : 9);
    ink(doc, row.strong ? INK : MUTED);
    if (row.strong) {
      doc.setDrawColor(RULE);
      doc.line(labelX, y - 4.6, right, y - 4.6);
    }
    doc.text(pdfText(row.label), labelX, y);
    ink(doc);
    doc.text(pdfText(row.value), right, y, { align: 'right' });
    y += row.strong ? 7 : 5.6;
  }
  y += 4;

  // Terms, bank details and notes.
  const block = (heading: string, lines: readonly string[]) => {
    if (lines.length === 0) return;
    if (y > height - 62) {
      doc.addPage();
      y = margin + 4;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    ink(doc);
    doc.text(pdfText(heading), margin, y);
    y += LINE + 0.6;
    doc.setFont('helvetica', 'normal');
    ink(doc, MUTED);
    for (const line of lines) {
      for (const wrapped of doc.splitTextToSize(pdfText(line), width - 2 * margin) as string[]) {
        doc.text(wrapped, margin, y);
        y += LINE;
      }
    }
    y += 2;
  };
  block(t('bills.print.paymentTerms'), content.terms);
  block(t('bills.print.bankDetails'), content.bank);
  block(t('bills.print.notes'), content.notes);

  // Signature boxes at the foot of the last page.
  const boxHeight = 30;
  if (y > height - margin - boxHeight - 4) {
    doc.addPage();
    y = margin + 4;
  }
  const top = height - margin - boxHeight;
  const gap = 8;
  const count = content.signatures.length;
  const boxWidth = (width - 2 * margin - gap * (count - 1)) / count;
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
    doc.text(pdfText(t('bills.print.sign.name')), x + 2, top + 16);
    doc.text(pdfText(t('bills.print.sign.signature')), x + 2, top + 22);
    doc.text(pdfText(t('bills.print.sign.date')), x + 2, top + 28);
    doc.line(x + 14, top + 16.5, x + boxWidth - 3, top + 16.5);
    doc.line(x + 20, top + 22.5, x + boxWidth - 3, top + 22.5);
    doc.line(x + 12, top + 28.5, x + boxWidth - 3, top + 28.5);
  });

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    if (content.stamp) stamp(doc, content.stamp, width, height);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    ink(doc, MUTED);
    doc.text(pdfText(t('bills.print.page', { page, pages })), right, height - 6, {
      align: 'right',
    });
  }
}

// ------------------------------------------------------------------- receipt

/** Draws the compact roll and returns the y it ended at, so the page can be cut to fit. */
function drawReceipt(doc: jsPDF, content: BillPrintContent, logo: PdfLogo | null): number {
  const { width, margin } = RECEIPT;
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
  centred(`${content.title.toUpperCase()}  ${content.billNo}`, 8.5, true);
  y += 0.5;
  for (const fact of content.facts) pair(fact.label, fact.value);
  rule();
  for (const [index, line] of content.partyLines.entries())
    centred(line, index === 0 ? 8 : 7, index === 0, index === 0 ? INK : MUTED);
  rule();

  for (const row of content.table.rows) {
    // Item name on its own line, then "qty x price" on the left and the amount on the right.
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    ink(doc);
    for (const wrapped of doc.splitTextToSize(
      pdfText(row[2] ?? ''),
      width - 2 * margin,
    ) as string[]) {
      doc.text(wrapped, margin, y);
      y += 3.3;
    }
    doc.setFont('helvetica', 'normal');
    ink(doc, MUTED);
    const discount = row[5] && row[5] !== '-' ? `  -${row[5]}` : '';
    doc.text(pdfText(`${row[3] ?? ''} x ${row[4] ?? ''}${discount}`), margin, y);
    ink(doc);
    doc.text(pdfText(row[6] ?? ''), right, y, { align: 'right' });
    y += 4;
  }
  rule();
  for (const row of content.totals) pair(row.label, row.value, row.strong === true);
  rule();
  for (const line of [...content.terms, ...content.bank, ...content.notes])
    centred(line, 7, false, MUTED);
  y += 6;
  doc.setDrawColor(RULE);
  doc.line(margin + 4, y, right - 4, y);
  y += 3;
  centred(content.signatures[1] ?? '', 7, false, MUTED);
  return y + margin;
}

// ----------------------------------------------------------------- the file

/** Draws the bill in the chosen layout and returns the document. */
export function buildBillPdf(
  input: BillPrintInput,
  layout: BillLayout,
  logo: PdfLogo | null = null,
): jsPDF {
  const content = buildBillPrint(input);
  if (layout === 'a4') {
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    drawA4(doc, content, logo);
    return doc;
  }
  // The roll has no fixed length: draw once on a tall page to measure, then cut it to fit.
  const probe = new jsPDF({ unit: 'mm', format: [RECEIPT.width, 2000] });
  const length = Math.max(60, Math.ceil(drawReceipt(probe, content, logo)));
  const doc = new jsPDF({ unit: 'mm', format: [RECEIPT.width, length] });
  drawReceipt(doc, content, logo);
  if (content.stamp) stamp(doc, content.stamp, RECEIPT.width, length);
  return doc;
}

/**
 * Loads a logo from its URL as a PNG data URL. Returns null when it cannot be
 * read (no logo, a network error, or the storage bucket refusing cross-origin
 * reads), so a bill always prints, just without the logo.
 */
export function loadPdfLogo(url: string): Promise<PdfLogo | null> {
  if (url === '') return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d');
        if (!context || canvas.width === 0 || canvas.height === 0) {
          resolve(null);
          return;
        }
        context.drawImage(image, 0, 0);
        resolve({
          dataUrl: canvas.toDataURL('image/png'),
          width: canvas.width,
          height: canvas.height,
        });
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

/** Saves the PDF to the user's device. */
export function downloadBillPdf(
  input: BillPrintInput,
  layout: BillLayout,
  logo: PdfLogo | null,
): void {
  buildBillPdf(input, layout, logo).save(billPdfFileName(input.bill));
}

/**
 * Opens the PDF in a new tab with the print dialog. When the browser blocks
 * the tab the file is downloaded instead, so the action never does nothing.
 */
export function printBillPdf(
  input: BillPrintInput,
  layout: BillLayout,
  logo: PdfLogo | null,
): void {
  const doc = buildBillPdf(input, layout, logo);
  doc.autoPrint();
  const url = URL.createObjectURL(doc.output('blob'));
  const opened = window.open(url, '_blank');
  if (opened === null) {
    URL.revokeObjectURL(url);
    doc.save(billPdfFileName(input.bill));
    return;
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
