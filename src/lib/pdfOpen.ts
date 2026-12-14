import type { jsPDF } from 'jspdf';

/**
 * Opens a built PDF in a new tab with the print dialog; downloads it under
 * `fileName` when the browser blocks the tab. The one place every printable
 * document (bill, receipt, GRN, loading, deposit slip, statement) goes through.
 */
export function openPdfForPrint(doc: jsPDF, fileName: string): void {
  doc.autoPrint();
  const url = URL.createObjectURL(doc.output('blob'));
  if (window.open(url, '_blank') === null) {
    URL.revokeObjectURL(url);
    doc.save(fileName);
    return;
  }
  // The new tab needs the URL until it has loaded it.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
