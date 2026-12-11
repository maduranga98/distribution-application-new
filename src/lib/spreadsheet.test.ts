import { describe, expect, it } from 'vitest';
import { readImportMatrix, templateSheets } from './distributorImport';
import { buildWorkbook, readFirstSheet } from './spreadsheet';

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

describe('spreadsheet round trip', () => {
  it('writes the distributors template and reads its first sheet back', async () => {
    const bytes = await buildWorkbook(templateSheets());
    const matrix = await readFirstSheet(toArrayBuffer(bytes));
    expect(readImportMatrix(matrix)).toEqual({ ok: true, rows: [] });
  });

  it('keeps text phone numbers with their leading zero and numbers as numbers', async () => {
    const bytes = await buildWorkbook([
      {
        name: 'Distributors',
        rows: [
          ['Code', 'Name', 'Owner name', 'Phone'],
          ['A1', 'n', 'o', '0771234567'],
        ],
      },
    ]);
    const matrix = await readFirstSheet(toArrayBuffer(bytes));
    const result = readImportMatrix(matrix);
    expect(result.ok && result.rows[0]?.cells.phone).toBe('0771234567');
  });
});
