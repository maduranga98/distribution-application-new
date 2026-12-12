import { jsPDF } from 'jspdf';
import type { PdfLogo } from './billPdf';
import { pdfText } from './grnPrint';
import {
  buildReceipt,
  receiptFileName,
  type ReceiptContent,
  type ReceiptInput,
  type ReceiptLayout,
} from './receiptPrint';

const A4 = { width: 210, height: 148, margin: 14 } as const;
const ROLL = { width: 80, margin: 4 } as const;
const INK = 20;
const MUTED = 110;
const RULE = 200;
const LINE = 4.6;

function ink(doc: jsPDF, gray = INK): void {
  doc.setTextColor(gray);
}

function stampText(doc: jsPDF, text: string, width: number, height: number): void {
  if (text === '') return;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(width > 100 ? 54 : 20);
  doc.setTextColor(225);
  doc.text(pdfText(text), width / 2, height / 2, { align: 'center', angle: 30 });
  ink(doc);
}

function fit(logo: PdfLogo, maxWidth: number, maxHeight: number): { w: number; h: number } {
  const ratio = logo.width / logo.height;
  const w = Math.min(maxWidth, maxHeight * ratio);
  return { w, h: w / ratio };
}

/** A half-page A4 (A5 landscape width) receipt. */
function drawA4(doc: jsPDF, content: ReceiptContent, logo: PdfLogo | null): void {
  const { width, height, margin } = A4;
  const right = width - margin;
  let y = margin;
  stampText(doc, content.stamp, width, height);

  let textX = margin;
  if (logo) {
    const size = fit(logo, 34, 16);
    doc.addImage(logo.dataUrl, 'PNG', margin, y, size.w, size.h);
    textX = margin + size.w + 4;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  ink(doc);
  doc.text(pdfText(content.companyName), textX, y + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  ink(doc, MUTED);
  let headerY = y + 9.5;
  for (const line of content.companyLines) {
    doc.text(pdfText(line), textX, headerY);
    headerY += LINE - 0.4;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  ink(doc);
  doc.text(pdfText(content.title).toUpperCase(), right, y + 5, { align: 'right' });
  doc.setFontSize(11);
  doc.text(pdfText(content.receiptNo), right, y + 11, { align: 'right' });

  y = Math.max(headerY, y + (logo ? 18 : 13)) + 2;
  doc.setDrawColor(RULE);
  doc.line(margin, y, right, y);
  y += 6;

  const half = (width - 2 * margin) / 2;
  doc.setFontSize(9);
  content.facts.forEach((fact, index) => {
    const rowY = y + index * 5.6;
    doc.setFont('helvetica', 'normal');
    ink(doc, MUTED);
    doc.text(pdfText(fact.label), margin, rowY);
    doc.setFont('helvetica', 'bold');
    ink(doc);
    doc.text(pdfText(fact.value), margin + 30, rowY);
  });
  doc.setFont('helvetica', 'normal');
  ink(doc, MUTED);
  doc.text(pdfText(content.partyHeading), margin + half, y);
  let partyY = y + 5.6;
  content.partyLines.forEach((line, index) => {
    doc.setFont('helvetica', index === 0 ? 'bold' : 'normal');
    ink(doc, index === 0 ? INK : MUTED);
    for (const wrapped of doc.splitTextToSize(pdfText(line), half) as string[]) {
      doc.text(wrapped, margin + half, partyY);
      partyY += LINE;
    }
  });
  y = Math.max(y + content.facts.length * 5.6, partyY) + 3;

  // Bills the payment settled, up to what fits on the half page.
  if (content.allocationRows.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    ink(doc, MUTED);
    doc.text(pdfText(content.allocationHeaders[0] ?? ''), margin, y);
    doc.text(pdfText(content.allocationHeaders[1] ?? ''), margin + half - 4, y, { align: 'right' });
    y += 4.4;
    doc.setFont('helvetica', 'normal');
    ink(doc);
    const room = Math.max(1, Math.floor((height - 40 - y) / 4.4));
    const shown = content.allocationRows.slice(0, room);
    for (const row of shown) {
      doc.text(pdfText(row[0] ?? ''), margin, y);
      doc.text(pdfText(row[1] ?? ''), margin + half - 4, y, { align: 'right' });
      y += 4.4;
    }
    if (shown.length < content.allocationRows.length) {
      doc.text(`+ ${content.allocationRows.length - shown.length}`, margin, y);
      y += 4.4;
    }
  }

  // Amount box on the right.
  const boxX = margin + half;
  const boxTop = Math.min(y, height - 46) - (content.allocationRows.length > 0 ? 4 : 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  ink(doc, MUTED);
  doc.text(pdfText(content.title), boxX, boxTop + 6);
  doc.setFontSize(16);
  ink(doc);
  doc.text(pdfText(content.amount), right, boxTop + 6, { align: 'right' });
  if (content.onAccount !== '') {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    ink(doc, MUTED);
    doc.text(pdfText(content.onAccount), right, boxTop + 11, { align: 'right' });
  }

  // Signatures and footer.
  const signY = height - 20;
  doc.setDrawColor(RULE);
  const slot = (width - 2 * margin) / Math.max(1, content.signatures.length);
  content.signatures.forEach((label, index) => {
    const left = margin + index * slot;
    doc.line(left, signY, left + slot - 10, signY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    ink(doc, MUTED);
    doc.text(pdfText(label), left, signY + 4);
  });
  if (content.note || content.footer) {
    doc.setFontSize(8);
    ink(doc, MUTED);
    doc.text(pdfText(content.note || content.footer), margin, height - 8);
  }
}

/** An 80 mm roll receipt: one column, height set by the content. */
function drawRoll(doc: jsPDF, content: ReceiptContent, height: number): void {
  const { width, margin } = ROLL;
  const centre = width / 2;
  let y = margin + 3;
  stampText(doc, content.stamp, width, height);
  const centred = (text: string, size: number, bold: boolean, gray = INK) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    ink(doc, gray);
    for (const line of doc.splitTextToSize(pdfText(text), width - 2 * margin) as string[]) {
      doc.text(line, centre, y, { align: 'center' });
      y += size * 0.45 + 0.8;
    }
  };
  const pair = (left: string, right: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(8.5);
    ink(doc);
    doc.text(pdfText(left), margin, y);
    doc.text(pdfText(right), width - margin, y, { align: 'right' });
    y += 4.2;
  };
  const rule = () => {
    doc.setDrawColor(RULE);
    doc.line(margin, y - 2, width - margin, y - 2);
    y += 1.5;
  };

  centred(content.companyName, 11, true);
  for (const line of content.companyLines) centred(line, 7.5, false, MUTED);
  y += 1;
  centred(content.title.toUpperCase(), 10, true);
  centred(content.receiptNo, 9, false);
  rule();
  for (const fact of content.facts) pair(fact.label, fact.value);
  rule();
  centred(content.partyHeading, 7.5, false, MUTED);
  for (const line of content.partyLines) centred(line, 8.5, line === content.partyLines[0]);
  rule();
  for (const row of content.allocationRows) pair(row[0] ?? '', row[1] ?? '');
  if (content.allocationRows.length > 0) rule();
  pair(content.title, content.amount, true);
  if (content.onAccount !== '') pair('', content.onAccount);
  y += 6;
  doc.setDrawColor(RULE);
  doc.line(margin, y, width - margin, y);
  y += 3.6;
  centred(content.signatures[0] ?? '', 7.5, false, MUTED);
  if (content.note || content.footer) {
    y += 1;
    centred(content.note || content.footer, 7.5, false, MUTED);
  }
}

/** Estimated height of the roll receipt, so the page fits the content. */
function rollHeight(content: ReceiptContent): number {
  const lines =
    content.companyLines.length +
    content.facts.length +
    content.partyLines.length +
    content.allocationRows.length +
    (content.onAccount ? 1 : 0) +
    (content.note || content.footer ? 2 : 0);
  return Math.max(110, 62 + lines * 5);
}

export function buildReceiptPdf(
  input: ReceiptInput,
  layout: ReceiptLayout,
  logo: PdfLogo | null,
): jsPDF {
  const content = buildReceipt(input);
  if (layout === 'roll') {
    const height = rollHeight(content);
    const doc = new jsPDF({ unit: 'mm', format: [ROLL.width, height] });
    drawRoll(doc, content, height);
    return doc;
  }
  const doc = new jsPDF({ unit: 'mm', format: [A4.width, A4.height], orientation: 'landscape' });
  drawA4(doc, content, logo);
  return doc;
}

export function downloadReceiptPdf(
  input: ReceiptInput,
  layout: ReceiptLayout,
  logo: PdfLogo | null,
): void {
  buildReceiptPdf(input, layout, logo).save(receiptFileName(input.payment));
}

/** Opens the receipt with the print dialog; downloads it when the browser blocks the tab. */
export function printReceiptPdf(
  input: ReceiptInput,
  layout: ReceiptLayout,
  logo: PdfLogo | null,
): void {
  const doc = buildReceiptPdf(input, layout, logo);
  doc.autoPrint();
  const url = URL.createObjectURL(doc.output('blob'));
  const opened = window.open(url, '_blank');
  if (opened === null) {
    URL.revokeObjectURL(url);
    doc.save(receiptFileName(input.payment));
    return;
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
