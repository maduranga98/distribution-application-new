import type { CsvCell } from './csv';
import { toCsv } from './csv';
import { centsToDecimal } from './money';
import {
  changeInBasisPoints,
  FIGURE_KEYS,
  type EntityRow,
  type FigureKey,
  type MonthComparison,
  type MonthFigures,
} from './monthlySales';

export type MonthlyCsvInput = {
  month: string;
  figures: MonthFigures;
  comparison: MonthComparison;
  previous: string;
  lastYear: string;
  daily: { dates: readonly string[]; values: readonly number[] };
  reps: readonly (EntityRow & { name: string })[];
  routes: readonly (EntityRow & { name: string })[];
  /** Headers and labels, already in the user's language. */
  labels: {
    figure: Record<FigureKey, string>;
    thisMonth: string;
    previousMonth: string;
    changePercent: string;
    lastYear: string;
    day: string;
    sales: string;
    rep: string;
    route: string;
    netSales: string;
    previousNetSales: string;
    bills: string;
    collections: string;
  };
};

const MONEY_KEYS: ReadonlySet<FigureKey> = new Set<FigureKey>([
  'sales',
  'averageBill',
  'collections',
  'salesReturns',
  'marketReturns',
  'netSales',
]);

/**
 * A decimal text as a CSV cell. The CSV helper prefixes text that starts with "-"
 * (a spreadsheet could read it as a formula), which would put an apostrophe in
 * front of a negative figure; a negative one is therefore written as a number.
 */
function decimalCell(text: string): CsvCell {
  return text.startsWith('-') ? Number(text) : text;
}

function amount(key: FigureKey, value: number): CsvCell {
  return MONEY_KEYS.has(key) ? decimalCell(centsToDecimal(value)) : value;
}

/** Basis points as a plain decimal percent ("12.5"), empty when there is no base. */
export function percentCell(bp: number | null): CsvCell {
  if (bp === null) return '';
  const abs = Math.abs(bp);
  return decimalCell(`${bp < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`);
}

/** The monthly report as one CSV: the figures with both comparisons, the days, the reps and the routes. */
export function monthlySalesCsv(input: MonthlyCsvInput): string {
  const { labels } = input;
  const rows: CsvCell[][] = [
    [
      input.month,
      labels.thisMonth,
      `${labels.previousMonth} (${input.previous})`,
      labels.changePercent,
      `${labels.lastYear} (${input.lastYear})`,
      labels.changePercent,
    ],
  ];
  for (const key of FIGURE_KEYS) {
    const row = input.comparison[key];
    rows.push([
      labels.figure[key],
      amount(key, input.figures[key]),
      amount(key, row.month.previous),
      percentCell(row.month.changeBp),
      amount(key, row.lastYear.previous),
      percentCell(row.lastYear.changeBp),
    ]);
  }
  rows.push([], [labels.day, labels.sales]);
  input.daily.dates.forEach((date, index) =>
    rows.push([date, decimalCell(centsToDecimal(input.daily.values[index] ?? 0))]),
  );
  const entityBlock = (title: string, list: MonthlyCsvInput['reps']) => {
    rows.push(
      [],
      [title, labels.bills, labels.sales, labels.collections, labels.netSales, labels.previousNetSales, labels.changePercent],
    );
    for (const row of list) {
      rows.push([
        row.name,
        row.figures.billsCount,
        decimalCell(centsToDecimal(row.figures.sales)),
        decimalCell(centsToDecimal(row.figures.collections)),
        decimalCell(centsToDecimal(row.figures.netSales)),
        decimalCell(centsToDecimal(row.previous.netSales)),
        percentCell(changeInBasisPoints(row.figures.netSales, row.previous.netSales)),
      ]);
    }
  };
  entityBlock(labels.rep, input.reps);
  entityBlock(labels.route, input.routes);
  return toCsv(rows);
}
