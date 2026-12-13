import { jsPDF } from 'jspdf';
import { slipFileName } from './cheques';
import type { PdfLogo } from './billPdf';
import { buildDeposit, type DepositContent, type DepositInput } from './depositPrint';
import { pdfText } from './grnPrint';

const PAGE = { width: 210, height: 297, margin: 15 } as const;
const INK = 20;
const MUTED = 110;
const RULE = 200;
const ROW = 6.2;
/** Column x offsets from the left margin, and the right edge of the amount column. */
const COLS = [0, 10, 42, 118] as const;

function fit(logo: PdfLogo, maxWidth: number, maxHeight: number): { w: number; h: number } {
  const ratio = logo.width / logo.height;
  const w = Math.min(maxWidth, maxHeight * ratio);
  return { w, h: w / ratio };
}

function header(doc: jsPDF, content: DepositContent, logo: PdfLogo | null): number {
  const { width, margin } = PAGE;
  const right = width - margin;
  let y = margin;
  let textX = margin;
  if (logo) {
    const size = fit(logo, 38, 18);
    doc.addImage(logo.dataUrl, 'PNG', margin, y, size.w, size.h);
    textX = margin + size.w + 4;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(INK);
  doc.text(pdfText(content.companyName), textX, y + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(MUTED);
  let lineY = y + 9.5;
  for (const line of content.companyLines) {
    doc.text(pdfText(line), textX, lineY);
    lineY += 4.2;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(INK);
  doc.text(pdfText(content.title).toUpperCase(), right, y + 5, { align: 'right' });
  doc.setFontSize(11);
  doc.text(pdfText(content.depositNo), right, y + 11, { align: 'right' });

  y = Math.max(lineY, y + (logo ? 20 : 14)) + 2;
  doc.setDrawColor(RULE);
  doc.line(margin, y, right, y);
  y += 7;
  doc.setFontSize(9.5);
  for (const fact of content.facts) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(MUTED);
    doc.text(pdfText(fact.label), margin, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(INK);
    doc.text(pdfText(fact.value), margin + 32, y);
    y += 5.8;
  }
  return y + 3;
}

function tableHead(doc: jsPDF, content: DepositContent, y: number): number {
  const { margin, width } = PAGE;
  const right = width - margin;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(MUTED);
  content.headers.forEach((label, index) => {
    const numeric = content.numeric.includes(index);
    const x = index === 4 ? right : margin + (COLS[index] ?? 0) + (index === 0 ? 6 : 0);
    doc.text(pdfText(label), x, y, { align: numeric ? 'right' : 'left' });
  });
  doc.setDrawColor(RULE);
  doc.line(margin, y + 1.8, right, y + 1.8);
  return y + 7;
}

export function buildDepositPdf(input: DepositInput, logo: PdfLogo | null): jsPDF {
  const content = buildDeposit(input);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const { margin, width, height } = PAGE;
  const right = width - margin;
  let y = tableHead(doc, content, header(doc, content, logo));
  const bottom = height - 50;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(INK);
  for (const row of content.rows) {
    if (y > bottom) {
      doc.addPage();
      y = tableHead(doc, content, margin + 4);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(INK);
    }
    row.forEach((cell, index) => {
      const numeric = content.numeric.includes(index);
      const x = index === 4 ? right : margin + (COLS[index] ?? 0) + (index === 0 ? 6 : 0);
      const maxWidth = index === 2 ? 72 : index === 1 ? 30 : 40;
      const text = (doc.splitTextToSize(pdfText(cell), maxWidth) as string[])[0] ?? '';
      doc.text(text, x, y, { align: numeric ? 'right' : 'left' });
    });
    y += ROW;
  }

  if (y > height - 62) {
    doc.addPage();
    y = margin + 4;
  }
  doc.setDrawColor(RULE);
  doc.line(margin, y - 3, right, y - 3);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(MUTED);
  doc.text(pdfText(content.count), margin, y + 2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(INK);
  doc.text(pdfText(content.totalLabel), right - 52, y + 3);
  doc.text(pdfText(content.total), right, y + 3, { align: 'right' });

  const signY = Math.max(y + 28, height - 38);
  doc.setDrawColor(INK);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(MUTED);
  content.signatures.forEach((label, index) => {
    const x = margin + index * 95;
    doc.line(x, signY, x + 70, signY);
    doc.text(pdfText(label), x, signY + 4.5);
  });
  return doc;
}

export function downloadDepositPdf(input: DepositInput, logo: PdfLogo | null): void {
  buildDepositPdf(input, logo).save(slipFileName(input.deposit, 'pdf'));
}

/** Opens the print dialog in a new tab; downloads the file when the browser blocks the tab. */
export function printDepositPdf(input: DepositInput, logo: PdfLogo | null): void {
  const doc = buildDepositPdf(input, logo);
  doc.autoPrint();
  const url = URL.createObjectURL(doc.output('blob'));
  if (window.open(url, '_blank') === null) {
    URL.revokeObjectURL(url);
    doc.save(slipFileName(input.deposit, 'pdf'));
    return;
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
