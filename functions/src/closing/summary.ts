/**
 * The rep's day in money, for the distributor's day end:
 *   sales - credit given - cheques - bank + credit collected - cash returns = cash
 * Pure: reads the day's invoices and payments, writes nothing. Integer cents.
 */

export type SoldLine = { productId: string; qty: number; amount: number };

export type DaySummary = {
  sold: SoldLine[];
  bills: number;
  sales: number;
  /** The part of today's bills nobody paid today. */
  creditGiven: number;
  cheques: number;
  bank: number;
  /** Money taken today against earlier bills. */
  creditCollected: number;
  /** Every return of the day. */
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

export function summariseDay(
  invoices: readonly InvoiceForSummary[],
  payments: readonly PaymentForSummary[],
): DaySummary {
  const sold = new Map<string, SoldLine>();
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
    for (const line of list(invoice.lines)) {
      const { productId } = line;
      if (typeof productId !== 'string' || productId === '') continue;
      const row = sold.get(productId) ?? { productId, qty: 0, amount: 0 };
      row.qty += cents(line.qty);
      row.amount += cents(line.lineTotal);
      sold.set(productId, row);
    }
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
    sold: [...sold.values()].sort((a, b) => a.productId.localeCompare(b.productId)),
    bills: todaysBills.size,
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
