/**
 * The shape of a report table and how its cells are written on screen, in CSV
 * and in the PDF. Pure, so it is unit tested. Money is integer LKR cents,
 * percentages are basis points, durations are whole minutes.
 */

import { toCsv, type CsvCell } from './csv';
import { formatDuration } from './fulfilment';
import { centsToDecimal, formatLkr } from './money';
import { formatBasisPoints } from './stats';

export type CellKind = 'text' | 'money' | 'count' | 'percent' | 'duration';

export type ReportColumn<Row> = {
  id: string;
  header: string;
  kind: CellKind;
  /** What the cell holds: text for 'text', a number for every other kind. */
  value: (row: Row) => string | number;
  /** Totals row: the sum of the column, or a function of the rows. Omit for no total. */
  total?: 'sum' | ((rows: readonly Row[]) => number);
};

const countFormat = new Intl.NumberFormat('en-US');

/** A cell as the reader sees it. */
export function formatCell(kind: CellKind, value: string | number): string {
  if (typeof value === 'string') return value;
  switch (kind) {
    case 'money':
      return formatLkr(value);
    case 'count':
      return countFormat.format(value);
    case 'percent':
      return formatBasisPoints(value);
    case 'duration':
      return formatDuration(value);
    case 'text':
      return String(value);
  }
}

/** A cell as it goes into a CSV: money as a plain decimal, other numbers unformatted. */
export function csvCell(kind: CellKind, value: string | number): CsvCell {
  if (typeof value === 'string') return value;
  return kind === 'money' ? centsToDecimal(value) : value;
}

export function isNumeric(kind: CellKind): boolean {
  return kind !== 'text';
}

/** The total of one column over `rows`, or null when the column has none. */
export function columnTotal<Row>(column: ReportColumn<Row>, rows: readonly Row[]): number | null {
  if (column.total === undefined || column.kind === 'text') return null;
  if (column.total === 'sum') {
    return rows.reduce((sum, row) => {
      const value = column.value(row);
      return sum + (typeof value === 'number' ? value : 0);
    }, 0);
  }
  return column.total(rows);
}

/** The cells of the totals row, as text. The first cell carries the label unless it has a total itself. */
export function totalCells<Row>(
  columns: readonly ReportColumn<Row>[],
  rows: readonly Row[],
  label: string,
): string[] {
  return columns.map((column, index) => {
    const total = columnTotal(column, rows);
    if (total !== null) return formatCell(column.kind, total);
    return index === 0 ? label : '';
  });
}

/** Every row as text cells, for the PDF. */
export function textRows<Row>(
  columns: readonly ReportColumn<Row>[],
  rows: readonly Row[],
): string[][] {
  return rows.map((row) => columns.map((column) => formatCell(column.kind, column.value(row))));
}

/** The whole report as CSV: a header, every row and a totals row when any column has a total. */
export function reportCsv<Row>(
  columns: readonly ReportColumn<Row>[],
  rows: readonly Row[],
  totalLabel: string,
): string {
  const lines: CsvCell[][] = [columns.map((column) => column.header)];
  for (const row of rows) {
    lines.push(columns.map((column) => csvCell(column.kind, column.value(row))));
  }
  if (rows.length > 0 && columns.some((column) => column.total !== undefined)) {
    lines.push(
      columns.map((column, index) => {
        const total = columnTotal(column, rows);
        if (total !== null) return csvCell(column.kind, total);
        return index === 0 ? totalLabel : '';
      }),
    );
  }
  return toCsv(lines);
}

/** A file name such as sales-by-rep-2026-12-01-2026-12-11.csv. */
export function reportFileName(
  id: string,
  from: string,
  to: string,
  extension: 'csv' | 'pdf',
): string {
  const period = from && to ? `-${from}-${to}` : '';
  return `${id}${period}.${extension}`;
}
