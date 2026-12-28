/**
 * The rep's day in money, for the distributor's day end:
 *   items sold - sales returns - market returns = sales
 *   sales - credit given - cheques - bank + credit collected - cash returns = cash
 * Returns taken off a bill are already out of its total, so they come off once.
 * Pure: reads the day's invoices and payments, writes nothing. Integer cents.
 */

export type SoldLine = { productId: string; qty: number; amount: number };

export type DaySummary = {
  sold: SoldLine[];
  bills: number;
  /** Value of the items on the day's bills, before returns. */
  gross: number;
  /** Good and market goods taken off the day's bills. */
  salesReturned: SoldLine[];
  salesReturnAmount: number;
  marketReturned: SoldLine[];
  marketReturnAmount: number;
  /** What the day's bills came to after returns. */
  sales: number;
  /** The part of today's bills nobody paid today. */
  creditGiven: number;
  cheques: number;
  bank: number;
  /** Money taken today against earlier bills. */
  creditCollected: number;
  /** Every return written as its own invoice (older app versions). */
  returns: number;
  /** The returns paid back in cash; the rest came off the shop's balance. */
  cashReturns: number;
  /** Negative when more cash was paid back than collected. */
  cash: number;
};

export type InvoiceForSummary = { id: string } & Record<string, unknown>;

export type PaymentForSummary = {
  type: unknown;
  method: unknown;
  status: unknown;
  amount: unknown;
  allocations: unknown;
};

const VOID = ['void', 'voided', 'cancelled', 'canceled', 'rejected', 'bounced'];

function cents(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function list(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? (value as unknown[]).map(record) : [];
}

function live(status: unknown): boolean {
  return typeof status !== 'string' || !VOID.includes(status.toLowerCase());
}

/** Adds the lines to the running total of each product. */
function collect(into: Map<string, SoldLine>, lines: unknown): void {
  for (const line of list(lines)) {
    const { productId } = line;
    if (typeof productId !== 'string' || productId === '') continue;
    const row = into.get(productId) ?? { productId, qty: 0, amount: 0 };
    row.qty += cents(line.qty);
    row.amount += cents(line.lineTotal);
    into.set(productId, row);
  }
}

function rows(map: Map<string, SoldLine>): SoldLine[] {
  return [...map.values()].sort((a, b) => a.productId.localeCompare(b.productId));
}

export function summariseDay(
  invoices: readonly InvoiceForSummary[],
  payments: readonly PaymentForSummary[],
): DaySummary {
  const sold = new Map<string, SoldLine>();
  const salesReturned = new Map<string, SoldLine>();
  const marketReturned = new Map<string, SoldLine>();
  let salesReturnAmount = 0;
  let marketReturnAmount = 0;
  const todaysBills = new Set<string>();
  let sales = 0;
  let returns = 0;
  let cashReturns = 0;

  for (const invoice of invoices) {
    if (!live(invoice.status)) continue;
    const total = cents(invoice.total);
    if (invoice.type === 'return') {
      returns += total;
      if (invoice.cashRefund === true) cashReturns += total;
      continue;
    }
    if (invoice.type !== 'sale') continue;
    todaysBills.add(invoice.id);
    sales += total;
    collect(sold, invoice.lines);
    collect(salesReturned, invoice.returnLines);
    collect(marketReturned, invoice.marketLines);
    salesReturnAmount += cents(invoice.returnTotal);
    marketReturnAmount += cents(invoice.marketTotal);
  }

  let taken = 0;
  let cash = 0;
  let cheques = 0;
  let bank = 0;
  let paidOnTodaysBills = 0;
  for (const payment of payments) {
    const amount = cents(payment.amount);
    if (payment.type !== 'customer' || amount === 0 || !live(payment.status)) continue;
    // A cheque already banked was handed in before this closing.
    if (payment.method === 'cheque' && payment.status !== 'received') continue;
    if (payment.method === 'cash') cash += amount;
    else if (payment.method === 'cheque') cheques += amount;
    else bank += amount;
    taken += amount;
    const onToday = list(payment.allocations)
      .filter((part) => typeof part.invoiceId === 'string' && todaysBills.has(part.invoiceId))
      .reduce((total, part) => total + cents(part.amount), 0);
    paidOnTodaysBills += Math.min(onToday, amount);
  }
  paidOnTodaysBills = Math.min(paidOnTodaysBills, sales);

  return {
    sold: rows(sold),
    bills: todaysBills.size,
    gross: sales + salesReturnAmount + marketReturnAmount,
    salesReturned: rows(salesReturned),
    salesReturnAmount,
    marketReturned: rows(marketReturned),
    marketReturnAmount,
    sales,
    creditGiven: sales - paidOnTodaysBills,
    cheques,
    bank,
    creditCollected: taken - paidOnTodaysBills,
    returns,
    cashReturns,
    cash: cash - cashReturns,
  };
}
