/**
 * Reading and writing .xlsx files with SheetJS. The library is loaded on
 * demand so it stays out of the main bundle.
 */

/** Largest spreadsheet accepted for import. */
export const MAX_SPREADSHEET_BYTES = 5 * 1024 * 1024;

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The rows of the first sheet as raw cell values (numbers stay numbers). */
export async function readFirstSheet(data: ArrayBuffer): Promise<unknown[][]> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(data, { type: 'array' });
  const name = workbook.SheetNames[0];
  const sheet = name === undefined ? undefined : workbook.Sheets[name];
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: '',
    blankrows: true,
  });
}

/** A workbook with one sheet per entry, as .xlsx bytes. */
export async function buildWorkbook(
  sheets: readonly { name: string; rows: readonly (readonly string[])[] }[],
): Promise<Uint8Array> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const worksheet = XLSX.utils.aoa_to_sheet(sheet.rows.map((row) => [...row]));
    const widest = sheet.rows.reduce((max, row) => Math.max(max, row.length), 0);
    worksheet['!cols'] = Array.from({ length: widest }, (_, column) => ({
      wch: Math.min(60, Math.max(12, ...sheet.rows.map((row) => (row[column] ?? '').length + 2))),
    }));
    XLSX.utils.book_append_sheet(workbook, worksheet, sheet.name.slice(0, 31));
  }
  const output: unknown = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' });
  return new Uint8Array(output as ArrayBuffer);
}

/** Saves bytes as a file download. */
export function downloadBytes(filename: string, bytes: Uint8Array, mime: string): void {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
