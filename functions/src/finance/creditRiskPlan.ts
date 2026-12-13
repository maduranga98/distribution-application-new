/**
 * What the daily credit-risk check decides, as pure functions. creditRisk.ts
 * reads the documents, asks these, and writes the answer. The check never
 * puts a shop on hold: it only suggests, in a notification, and marks a
 * promise that was not kept.
 */

const DAY_MS = 86_400_000;

/** Whole days from `from` to `to`, both YYYY-MM-DD (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** The date `days` after a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export type RiskCustomer = {
  id: string;
  name: string;
  distributorId: string;
  balance: number;
  /** 0 means no limit. */
  creditLimit: number;
  creditDays: number;
  creditHold: boolean;
  active: boolean;
};

export type RiskInvoice = {
  customerId: string;
  /** YYYY-MM-DD issued. */
  date: string;
  /** YYYY-MM-DD, or '' when the invoice has none. */
  dueDate: string;
  /** Cents still owed. */
  due: number;
};

export type OpenPromise = {
  id: string;
  customerId: string;
  distributorId: string;
  /** YYYY-MM-DD the shop promised to pay by. */
  promisedDate: string;
  /** The shop's balance when the promise was logged. */
  balanceAtPromise: number;
};

export type RiskReason = 'over_limit' | 'overdue';

export type RiskEntry = {
  customerId: string;
  name: string;
  reasons: RiskReason[];
  balance: number;
  /** Days the oldest open invoice is past its allowed days plus the grace. 0 when none is. */
  overdueDays: number;
};

export type RiskNotification = {
  /** Deterministic id, so a retried run writes one notification per distributor and day. */
  id: string;
  distributorId: string;
  count: number;
  overLimit: number;
  overdue: number;
  /** The worst first, at most MAX_LISTED. */
  customers: RiskEntry[];
};

export type RiskPlan = {
  notifications: RiskNotification[];
  /** Promises whose date passed with the balance not reduced. */
  brokenPromiseIds: string[];
};

/** Most shops named in one notification. */
export const MAX_LISTED = 20;

/** The due date of an invoice: its own, or its issue date plus the shop's credit days. */
export function dueDateOf(invoice: RiskInvoice, creditDays: number): string {
  return invoice.dueDate !== '' ? invoice.dueDate : addDays(invoice.date, Math.max(0, creditDays));
}

export function planCreditRisk(input: {
  today: string;
  graceDays: number;
  customers: readonly RiskCustomer[];
  invoices: readonly RiskInvoice[];
  promises: readonly OpenPromise[];
}): RiskPlan {
  const grace = Math.max(0, Math.floor(input.graceDays));
  const byCustomer = new Map<string, RiskInvoice[]>();
  for (const invoice of input.invoices) {
    if (invoice.due <= 0) continue;
    const list = byCustomer.get(invoice.customerId) ?? [];
    list.push(invoice);
    byCustomer.set(invoice.customerId, list);
  }

  const grouped = new Map<string, RiskEntry[]>();
  const balances = new Map<string, number>();
  for (const customer of input.customers) {
    balances.set(customer.id, customer.balance);
    // Shops already on hold, inactive or owing nothing need no suggestion.
    if (customer.creditHold || !customer.active || customer.balance <= 0) continue;
    if (customer.distributorId === '') continue;

    const reasons: RiskReason[] = [];
    if (customer.creditLimit > 0 && customer.balance > customer.creditLimit) {
      reasons.push('over_limit');
    }
    let overdueDays = 0;
    for (const invoice of byCustomer.get(customer.id) ?? []) {
      const late = daysBetween(dueDateOf(invoice, customer.creditDays), input.today) - grace;
      if (late > 0) overdueDays = Math.max(overdueDays, late);
    }
    if (overdueDays > 0) reasons.push('overdue');
    if (reasons.length === 0) continue;

    const list = grouped.get(customer.distributorId) ?? [];
    list.push({
      customerId: customer.id,
      name: customer.name,
      reasons,
      balance: customer.balance,
      overdueDays,
    });
    grouped.set(customer.distributorId, list);
  }

  const notifications: RiskNotification[] = [];
  for (const [distributorId, entries] of grouped) {
    entries.sort(
      (a, b) =>
        b.reasons.length - a.reasons.length ||
        b.overdueDays - a.overdueDays ||
        b.balance - a.balance ||
        a.customerId.localeCompare(b.customerId),
    );
    notifications.push({
      id: `credit_risk_${distributorId}_${input.today}`,
      distributorId,
      count: entries.length,
      overLimit: entries.filter((entry) => entry.reasons.includes('over_limit')).length,
      overdue: entries.filter((entry) => entry.reasons.includes('overdue')).length,
      customers: entries.slice(0, MAX_LISTED),
    });
  }
  notifications.sort((a, b) => a.distributorId.localeCompare(b.distributorId));

  const brokenPromiseIds = input.promises
    .filter((promise) => {
      if (promise.promisedDate === '' || promise.promisedDate >= input.today) return false;
      const balance = balances.get(promise.customerId);
      // A shop we cannot find is left alone; a balance that has not gone down broke the promise.
      return balance !== undefined && balance >= promise.balanceAtPromise;
    })
    .map((promise) => promise.id)
    .sort();

  return { notifications, brokenPromiseIds };
}
