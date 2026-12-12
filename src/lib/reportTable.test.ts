import { describe, expect, it } from 'vitest';
import {
  columnTotal,
  csvCell,
  formatCell,
  reportCsv,
  reportFileName,
  textRows,
  totalCells,
  type ReportColumn,
} from './reportTable';

type Row = { name: string; sales: number; bills: number; share: number; minutes: number };

const COLUMNS: ReportColumn<Row>[] = [
  { id: 'name', header: 'Name', kind: 'text', value: (row) => row.name },
  { id: 'sales', header: 'Sales', kind: 'money', value: (row) => row.sales, total: 'sum' },
  { id: 'bills', header: 'Bills', kind: 'count', value: (row) => row.bills, total: 'sum' },
  { id: 'share', header: 'Share', kind: 'percent', value: (row) => row.share },
  {
    id: 'minutes',
    header: 'Time',
    kind: 'duration',
    value: (row) => row.minutes,
    total: (rows) => Math.round(rows.reduce((sum, row) => sum + row.minutes, 0) / rows.length),
  },
];

const ROWS: Row[] = [
  { name: 'Kandy, "Hill" Traders', sales: 123_456, bills: 1_200, share: 6_667, minutes: 90 },
  { name: '=cmd', sales: 100, bills: 3, share: 3_333, minutes: 150 },
];

describe('formatCell and csvCell', () => {
  it('writes each kind for the screen', () => {
    expect(formatCell('money', 123_456)).toBe('Rs. 1,234.56');
    expect(formatCell('count', 1_200)).toBe('1,200');
    expect(formatCell('percent', 6_667)).toBe('66.7%');
    expect(formatCell('duration', 90)).toBe('1 h 30 m');
    expect(formatCell('text', 'abc')).toBe('abc');
    expect(formatCell('money', 'n/a')).toBe('n/a');
  });

  it('writes money as a plain decimal and everything else as it is in a CSV', () => {
    expect(csvCell('money', 123_456)).toBe('1234.56');
    expect(csvCell('count', 1_200)).toBe(1_200);
    expect(csvCell('percent', 6_667)).toBe(6_667);
    expect(csvCell('text', 'abc')).toBe('abc');
  });
});

describe('totals', () => {
  it('sums, calls the function and skips columns without a total', () => {
    expect(columnTotal(COLUMNS[1]!, ROWS)).toBe(123_556);
    expect(columnTotal(COLUMNS[2]!, ROWS)).toBe(1_203);
    expect(columnTotal(COLUMNS[3]!, ROWS)).toBeNull();
    expect(columnTotal(COLUMNS[4]!, ROWS)).toBe(120);
    expect(columnTotal(COLUMNS[0]!, ROWS)).toBeNull();
  });

  it('puts the label in the first cell and totals under their columns', () => {
    expect(totalCells(COLUMNS, ROWS, 'Total')).toEqual([
      'Total',
      'Rs. 1,235.56',
      '1,203',
      '',
      '2 h 0 m',
    ]);
  });
});

describe('textRows and reportCsv', () => {
  it('formats rows for the PDF', () => {
    expect(textRows(COLUMNS, ROWS)[0]).toEqual([
      'Kandy, "Hill" Traders',
      'Rs. 1,234.56',
      '1,200',
      '66.7%',
      '1 h 30 m',
    ]);
  });

  it('writes a CSV with quoting, formula protection and a totals row', () => {
    const lines = reportCsv(COLUMNS, ROWS, 'Total').split('\r\n');
    expect(lines[0]).toBe('Name,Sales,Bills,Share,Time');
    expect(lines[1]).toBe('"Kandy, ""Hill"" Traders",1234.56,1200,6667,90');
    expect(lines[2]).toBe("'=cmd,1.00,3,3333,150");
    expect(lines[3]).toBe('Total,1235.56,1203,,120');
  });

  it('leaves out the totals row for an empty report or one without totals', () => {
    expect(reportCsv(COLUMNS, [], 'Total').split('\r\n')).toHaveLength(1);
    expect(reportCsv([COLUMNS[0]!], ROWS, 'Total').split('\r\n')).toHaveLength(3);
  });

  it('names the file after the report and period', () => {
    expect(reportFileName('sales-by-rep', '2026-12-01', '2026-12-11', 'csv')).toBe(
      'sales-by-rep-2026-12-01-2026-12-11.csv',
    );
    expect(reportFileName('ageing', '', '', 'pdf')).toBe('ageing.pdf');
  });
});
