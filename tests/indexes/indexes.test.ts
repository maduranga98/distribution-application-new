/**
 * Every Firestore query the app makes, written down once, and proof that
 * firestore.indexes.json serves it. A query that needs a composite index the
 * file does not have would fail in production with "The query requires an
 * index", so this test fails first.
 *
 * Add a line to QUERIES whenever you add a query. The rule it applies is
 * Firestore's own:
 *   - equality filters only (a list `in` counts as equality): no composite index
 *     is needed, the single-field indexes are merged;
 *   - an ordering or a range/inequality (!=, not-in, <, <=, >, >=) on a field
 *     needs a composite index made of the equality fields, then the ordered
 *     fields in order, unless there is nothing else but that one field;
 *   - an index can be read forwards or backwards;
 *   - several indexes that each hold one equality field plus the same ordered
 *     tail are merged to serve several equality filters.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Dir = 'asc' | 'desc';
type Q = {
  /** Collection (or collection group) id. */
  c: string;
  /** Where it is used, for the failure message. */
  at: string;
  /** Equality (==, in) fields. */
  eq?: string[];
  /** Range or inequality field, if any. */
  range?: string;
  /** orderBy fields, in order. */
  order?: [string, Dir][];
  /** A collection-group query. */
  group?: boolean;
};

type IndexField = { fieldPath: string; order?: 'ASCENDING' | 'DESCENDING'; arrayConfig?: string };
type Index = { collectionGroup: string; queryScope: string; fields: IndexField[] };
const file = JSON.parse(readFileSync('firestore.indexes.json', 'utf8')) as {
  indexes: Index[];
  fieldOverrides: {
    collectionGroup: string;
    fieldPath: string;
    indexes: { queryScope: string }[];
  }[];
};

/** The ordered tail a query needs: the range field first (Firestore adds it), then the orderBys. */
function tailOf(q: Q): [string, Dir][] {
  const order = q.order ?? [];
  const tail: [string, Dir][] = [];
  if (q.range && order[0]?.[0] !== q.range) tail.push([q.range, 'asc']);
  tail.push(...order);
  return tail;
}

function matches(index: Index, eq: ReadonlySet<string>, tail: [string, Dir][]): string[] | null {
  const fields = index.fields.filter((f) => f.fieldPath !== '__name__');
  if (fields.length < tail.length) return null;
  const prefix = fields.slice(0, fields.length - tail.length);
  const suffix = fields.slice(fields.length - tail.length);
  if (!prefix.every((f) => eq.has(f.fieldPath))) return null;
  const direction = (f: IndexField): Dir => (f.order === 'DESCENDING' ? 'desc' : 'asc');
  const same = suffix.every(
    (f, i) => f.fieldPath === tail[i]?.[0] && direction(f) === tail[i]?.[1],
  );
  const reversed = suffix.every(
    (f, i) => f.fieldPath === tail[i]?.[0] && direction(f) !== tail[i]?.[1],
  );
  const flipped = tail.length > 1 ? reversed : reversed;
  if (!same && !flipped) return null;
  return prefix.map((f) => f.fieldPath);
}

export function isServed(q: Q): boolean {
  const eq = new Set(q.eq ?? []);
  const tail = tailOf(q);
  if (tail.length === 0) return true;
  if (eq.size === 0 && tail.length === 1) return true; // automatic single-field index
  const scope = q.group ? 'COLLECTION_GROUP' : 'COLLECTION';
  const candidates = file.indexes.filter(
    (i) => i.collectionGroup === q.c && i.queryScope === scope,
  );
  const covered = new Set<string>();
  for (const index of candidates) {
    const used = matches(index, eq, tail);
    if (!used) continue;
    for (const field of used) covered.add(field);
    if (eq.size === 0 || [...eq].every((f) => covered.has(f))) return true;
  }
  return eq.size > 0 && [...eq].every((f) => covered.has(f));
}

const D = 'distributorId';

/** Client queries (src/data, src/features/reports) */
const CLIENT: Q[] = [
  // orders
  { c: 'orders', at: 'useOrders (company)', order: [['createdAt', 'desc']] },
  { c: 'orders', at: 'useOrders (distributor)', eq: [D], order: [['createdAt', 'desc']] },
  { c: 'orders', at: 'useDistributorDocs orders', eq: [D], order: [['createdAt', 'desc']] },
  { c: 'orders', at: 'overview order counts', eq: ['status'] },
  { c: 'orders', at: 'overview order counts (distributor)', eq: ['status', D] },
  { c: 'orders', at: 'overview sent_to_store', eq: ['status'], order: [['createdAt', 'asc']] },
  {
    c: 'orders',
    at: 'overview sent_to_store (distributor)',
    eq: ['status', D],
    order: [['createdAt', 'asc']],
  },
  { c: 'orders', at: 'useOpenOrders / deactivate guard', eq: [D], range: 'status' },
  {
    c: 'orders',
    at: 'OrderFulfilmentReport',
    eq: ['status'],
    range: 'createdAt',
    order: [['createdAt', 'desc']],
  },
  {
    c: 'orders',
    at: 'OrderFulfilmentReport (distributor)',
    eq: ['status', D],
    range: 'createdAt',
    order: [['createdAt', 'desc']],
  },
  // grns
  { c: 'grns', at: 'useGrns (company)', order: [['createdAt', 'desc']] },
  { c: 'grns', at: 'useGrns (direct-mode distributor)', eq: [D], order: [['createdAt', 'desc']] },
  { c: 'grns', at: 'useGrns (distributor)', eq: [D, 'status'], order: [['createdAt', 'desc']] },
  {
    c: 'grns',
    at: 'GrnDiscrepanciesReport',
    eq: ['status', 'discrepancy.hasDiscrepancy'],
    range: 'approvedAt',
    order: [['approvedAt', 'desc']],
  },
  {
    c: 'grns',
    at: 'GrnDiscrepanciesReport (distributor)',
    eq: [D, 'status', 'discrepancy.hasDiscrepancy'],
    range: 'approvedAt',
    order: [['approvedAt', 'desc']],
  },
  // invoices / bills
  { c: 'invoices', at: 'useBills (company)', eq: ['type'], order: [['createdAt', 'desc']] },
  { c: 'invoices', at: 'useBills (distributor)', eq: [D, 'type'], order: [['createdAt', 'desc']] },
  {
    c: 'invoices',
    at: 'useDistributorDocs bills',
    eq: [D, 'type'],
    order: [['createdAt', 'desc']],
  },
  { c: 'invoices', at: 'useOpenBills', eq: [D, 'type', 'status'] },
  {
    c: 'invoices',
    at: 'overdue bills (overview)',
    eq: ['type', 'status'],
    range: 'dueDate',
    order: [['dueDate', 'asc']],
  },
  {
    c: 'invoices',
    at: 'overdue bills (distributor)',
    eq: [D, 'type', 'status'],
    range: 'dueDate',
    order: [['dueDate', 'asc']],
  },
  {
    c: 'invoices',
    at: 'OutstandingAgeingReport bills',
    eq: ['type', 'status'],
    order: [['dueDate', 'asc']],
  },
  {
    c: 'invoices',
    at: 'OutstandingAgeingReport bills (distributor)',
    eq: [D, 'type', 'status'],
    order: [['dueDate', 'asc']],
  },
  {
    c: 'invoices',
    at: 'OutstandingAgeingReport shop invoices',
    eq: ['type'],
    range: 'balanceDue',
    order: [['balanceDue', 'desc']],
  },
  {
    c: 'invoices',
    at: 'OutstandingAgeingReport shop invoices (distributor)',
    eq: [D, 'type'],
    range: 'balanceDue',
    order: [['balanceDue', 'desc']],
  },
  { c: 'invoices', at: 'useBalanceSources (company)', order: [['createdAt', 'desc']] },
  { c: 'invoices', at: 'useBalanceSources (distributor)', eq: [D], order: [['createdAt', 'desc']] },
  { c: 'invoices', at: 'usePartySources', eq: [D, 'type', 'customerId'] },
  { c: 'invoices', at: 'useInvoiceBlocks counts', eq: ['repId'], range: 'invoiceSeq' },
  {
    c: 'invoices',
    at: 'useInvoiceBlocks counts (distributor)',
    eq: [D, 'repId'],
    range: 'invoiceSeq',
  },
  { c: 'invoices', at: 'useRepData recent', eq: [D, 'repId'], range: 'date' },
  // payments
  { c: 'payments', at: 'usePayments (company)', order: [['createdAt', 'desc']] },
  { c: 'payments', at: 'usePayments (distributor)', eq: [D], order: [['createdAt', 'desc']] },
  { c: 'payments', at: 'useDistributorDocs payments', eq: [D], order: [['createdAt', 'desc']] },
  { c: 'payments', at: 'cheques', eq: ['method'], order: [['createdAt', 'desc']] },
  { c: 'payments', at: 'cheques (distributor)', eq: [D, 'method'], order: [['createdAt', 'desc']] },
  { c: 'payments', at: 'useBalanceSources (company)', order: [['createdAt', 'desc']] },
  { c: 'payments', at: 'useBalanceSources (distributor)', eq: [D], order: [['createdAt', 'desc']] },
  { c: 'payments', at: 'usePartySources', eq: [D, 'partyId', 'type'] },
  { c: 'paymentAllocations', at: 'usePayments allocations', eq: ['paymentId', D] },
  { c: 'paymentAllocations', at: 'useBills allocations', eq: ['billId', D] },
  { c: 'balanceAdjustments', at: 'useBalanceSources (company)', order: [['createdAt', 'desc']] },
  {
    c: 'balanceAdjustments',
    at: 'useBalanceSources (distributor)',
    eq: [D],
    order: [['createdAt', 'desc']],
  },
  {
    c: 'balanceAdjustments',
    at: 'customersRead / customersWrite openings',
    eq: [D, 'customerId', 'type'],
  },
  // customers
  { c: 'customers', at: 'customers list', order: [['nameLower', 'asc']] },
  ...[
    [D],
    ['routeId'],
    ['repId'],
    ['active'],
    [D, 'routeId'],
    [D, 'repId'],
    [D, 'active'],
    [D, 'routeId', 'repId', 'active'],
  ].map((eq): Q => ({
    c: 'customers',
    at: `customers list [${eq.join(',')}]`,
    eq,
    order: [['nameLower', 'asc']],
  })),
  { c: 'customers', at: 'route customers', eq: [D, 'routeId'] },
  { c: 'customers', at: 'customer code lookup', eq: [D, 'code'] },
  { c: 'customers', at: 'balances page (company)', range: 'balance' },
  { c: 'customers', at: 'balances page (distributor)', eq: [D], range: 'balance' },
  { c: 'customerRequests', at: 'requests queue', eq: ['status', D] },
  // stock
  { c: 'stockBalances', at: 'stock page (distributor)', eq: [D] },
  { c: 'stockBalances', at: 'StockOnHandReport', eq: ['locationType'] },
  { c: 'stockBalances', at: 'StockOnHandReport (distributor)', eq: [D, 'locationType'] },
  {
    c: 'stockBalances',
    at: 'low stock',
    eq: ['locationType'],
    range: 'qty',
    order: [['qty', 'asc']],
  },
  {
    c: 'stockBalances',
    at: 'low stock (distributor)',
    eq: [D, 'locationType'],
    range: 'qty',
    order: [['qty', 'asc']],
  },
  { c: 'stockBalances', at: 'store delete guard', eq: ['location'] },
  { c: 'stockMovements', at: 'movements', range: 'createdAt', order: [['createdAt', 'desc']] },
  {
    c: 'stockMovements',
    at: 'movements (distributor)',
    eq: [D],
    range: 'createdAt',
    order: [['createdAt', 'desc']],
  },
  {
    c: 'stockMovements',
    at: 'movements (product)',
    eq: ['productId'],
    range: 'createdAt',
    order: [['createdAt', 'desc']],
  },
  {
    c: 'stockMovements',
    at: 'movements (distributor, product)',
    eq: [D, 'productId'],
    range: 'createdAt',
    order: [['createdAt', 'desc']],
  },
  {
    c: 'stockMovements',
    at: 'product movements tab',
    eq: ['productId'],
    order: [['createdAt', 'desc']],
  },
  { c: 'stockMovements', at: 'opening movements', eq: ['type'] },
  {
    c: 'stockMovements',
    at: 'damaged and expired register',
    eq: ['type'],
    range: 'createdAt',
    order: [['createdAt', 'desc']],
  },
  {
    c: 'stockMovements',
    at: 'damaged and expired register (distributor)',
    eq: [D, 'type'],
    range: 'createdAt',
    order: [['createdAt', 'desc']],
  },
  {
    c: 'stockMovements',
    at: 'damaged and expired register (product)',
    eq: ['productId', 'type'],
    range: 'createdAt',
    order: [['createdAt', 'desc']],
  },
  {
    c: 'stockMovements',
    at: 'damaged and expired register (distributor, product)',
    eq: [D, 'productId', 'type'],
    range: 'createdAt',
    order: [['createdAt', 'desc']],
  },
  {
    c: 'stockMovements',
    at: "loading: yesterday's sales of a vehicle",
    eq: [D, 'fromLocation', 'type'],
    range: 'createdAt',
  },
  {
    c: 'stockMovements',
    at: 'loading board: vehicles out today (distributor)',
    eq: [D, 'type'],
    range: 'createdAt',
    order: [['createdAt', 'desc']],
  },
  {
    c: 'stockMovements',
    at: 'loading board: vehicles out today',
    eq: ['type'],
    range: 'createdAt',
    order: [['createdAt', 'desc']],
  },
  { c: 'loadings', at: 'loading list (company)', order: [['date', 'desc']] },
  { c: 'loadings', at: 'loading list (distributor)', eq: [D], order: [['date', 'desc']] },
  { c: 'attendance', at: 'loading board: attendance today', eq: ['date'] },
  { c: 'attendance', at: 'loading board: attendance today (distributor)', eq: [D, 'date'] },
  {
    c: 'dayClosings',
    at: 'loading board: closings today',
    range: 'createdAt',
    order: [['createdAt', 'desc']],
  },
  {
    c: 'dayClosings',
    at: 'loading board: closings today (distributor)',
    eq: [D],
    range: 'createdAt',
    order: [['createdAt', 'desc']],
  },
  { c: 'stockErrors', at: 'refused movements (distributor)', eq: [D] },
  { c: 'stocktakes', at: 'stocktake list', order: [['startedAt', 'desc']] },
  { c: 'stocktakes', at: 'stocktake list (distributor)', eq: [D], order: [['startedAt', 'desc']] },
  { c: 'stockAdjustRequests', at: 'approval requests', order: [['createdAt', 'desc']] },
  {
    c: 'stockAdjustRequests',
    at: 'approval requests (distributor)',
    eq: [D],
    order: [['createdAt', 'desc']],
  },
  // notifications, stats, sms
  {
    c: 'notifications',
    at: 'bell (company/store)',
    eq: ['audience'],
    order: [['createdAt', 'desc']],
  },
  {
    c: 'notifications',
    at: 'bell (distributor)',
    eq: ['audience', D],
    order: [['createdAt', 'desc']],
  },
  {
    c: 'dailyStats',
    at: 'stats (company)',
    eq: ['scope'],
    range: 'date',
    order: [['date', 'asc']],
  },
  {
    c: 'dailyStats',
    at: 'stats (distributor)',
    eq: [D, 'scope'],
    range: 'date',
    order: [['date', 'asc']],
  },
  { c: 'smsLog', at: 'SMS log page', range: 'createdAt', order: [['createdAt', 'desc']] },
  // targets, rep performance and the distributor home (equality filters only: no composite index)
  { c: 'targets', at: 'useTargets / loadTargets (company staff)', eq: ['month'] },
  { c: 'targets', at: 'useTargets / loadTargets (distributor)', eq: [D, 'month'] },
  { c: 'targets', at: 'rep app (own target)', eq: [D, 'repId', 'month'] },
  { c: 'dayClosings', at: 'home: closings waiting for approval', eq: [D, 'status'] },
  {
    c: 'payments',
    at: 'home: cheques due today and tomorrow',
    eq: [D, 'method', 'status', 'chequeDate'],
  },
  { c: 'followUps', at: 'home: broken promises', eq: [D, 'status'] },
  { c: 'marketReturns', at: 'home: returns still in the returns area', eq: [D, 'status'] },
  { c: 'marketClaims', at: 'home: open claims', eq: [D, 'status'] },
  { c: 'cashbook', at: 'home: cash entries of one day', eq: [D, 'date'] },
  { c: 'stockBalances', at: 'home: stock value', eq: [D] },
  // day closings and rep shortages
  { c: 'dayClosings', at: 'useClosings (company)', order: [['date', 'desc']] },
  { c: 'dayClosings', at: 'useClosings (distributor)', eq: [D], order: [['date', 'desc']] },
  { c: 'marketReturns', at: 'useMarketReturns (company)', order: [['date', 'desc']] },
  { c: 'marketReturns', at: 'useMarketReturns (distributor)', eq: [D], order: [['date', 'desc']] },
  { c: 'marketClaims', at: 'useMarketClaims (company)', order: [['submittedAt', 'desc']] },
  {
    c: 'marketClaims',
    at: 'useMarketClaims (distributor)',
    eq: [D],
    order: [['submittedAt', 'desc']],
  },
  {
    c: 'cashbook',
    at: "useCashbookMonth, useOpeningCash (a distributor's book, by date)",
    eq: [D],
    range: 'date',
    order: [['date', 'asc']],
  },
  {
    c: 'expenses',
    at: "useExpensesMonth (a distributor's expenses, by date)",
    eq: [D],
    range: 'date',
    order: [['date', 'desc']],
  },
  { c: 'repShortages', at: 'useRepShortages (company)', order: [['createdAt', 'desc']] },
  {
    c: 'repShortages',
    at: 'useRepShortages (distributor)',
    eq: [D],
    order: [['createdAt', 'desc']],
  },
  { c: 'loadings', at: 'useLoadingsOn (company)', eq: ['date'] },
  { c: 'loadings', at: 'useLoadingsOn (distributor)', eq: [D, 'date'] },
  // misc
  { c: 'users', at: 'staff users', eq: ['role'] },
  { c: 'users', at: 'distributor users', eq: [D] },
  { c: 'distributors', at: 'duplicate checks', eq: ['code'] },
  { c: 'products', at: 'duplicate checks', eq: ['code'] },
  { c: 'items', at: 'price list history guard', eq: ['priceListId'] },
];

/** Server queries (functions/src) */
const SERVER: Q[] = [
  {
    c: 'smsLog',
    at: 'retryQueuedSms',
    group: true,
    eq: ['status'],
    range: 'nextAttemptAt',
    order: [['nextAttemptAt', 'asc']],
  },
  { c: 'smsLog', at: 'smsDeliveryReceipt', group: true, eq: ['providerMessageId'] },
  { c: 'invoices', at: 'rep block void / manageBlocks', eq: ['repId'], range: 'invoiceSeq' },
  { c: 'invoices', at: 'finance recalc: customer invoices', eq: ['customerId'] },
  { c: 'invoices', at: 'finance recalc: distributor bills', eq: [D, 'type'] },
  { c: 'invoices', at: 'idempotent manual bill', eq: ['clientRef'] },
  { c: 'orders', at: 'idempotent placeOrder', eq: ['clientRef'] },
  { c: 'payments', at: 'finance recalc', eq: ['type', 'partyId'] },
  {
    c: 'payments',
    at: 'computeExpected: a rep’s payments for a day',
    eq: [D, 'receivedBy'],
    range: 'createdAt',
  },
  { c: 'stockBalances', at: 'computeExpected: a vehicle’s stock', eq: ['location'] },
  { c: 'balanceAdjustments', at: 'finance recalc (customer)', eq: ['customerId'] },
  { c: 'balanceAdjustments', at: 'finance recalc (distributor)', eq: ['partyType', 'partyId'] },
  { c: 'financeProcessed', at: 'finance recalc markers', eq: ['partyKey'] },
  { c: 'financeProcessed', at: 'nightly balance check', eq: ['status'] },
  { c: 'paymentAllocations', at: 'applyPayment', eq: ['billId', 'status'] },
  { c: 'reservations', at: 'order reservations', eq: ['orderId'] },
  {
    c: 'stockMovements',
    at: 'cancelLoading: a sale since the loading was posted',
    eq: ['fromLocation', 'type'],
    range: 'createdAt',
  },
  { c: 'stockMovements', at: 'recalc stock (from)', eq: ['fromLocation', 'productId'] },
  { c: 'stockMovements', at: 'recalc stock (to)', eq: ['toLocation', 'productId'] },
  { c: 'users', at: 'owners of a company', eq: ['role'] },
  { c: 'companies', at: 'daily summary', eq: ['settings.dailySummaryEmail'] },
];

describe('firestore.indexes.json', () => {
  const all = [...CLIENT, ...SERVER];

  it.each(all.map((q) => [`${q.c}: ${q.at}`, q] as const))('serves %s', (_name, q) => {
    expect(isServed(q), `${q.c} needs a composite index for ${JSON.stringify(q)}`).toBe(true);
  });

  it('would catch a missing index (self-check)', () => {
    expect(
      isServed({ c: 'orders', at: 'x', eq: ['nonexistentField'], order: [['createdAt', 'desc']] }),
    ).toBe(false);
    expect(isServed({ c: 'invoices', at: 'x', eq: [D], order: [['totals', 'asc']] })).toBe(false);
  });

  it('has collection-group enabled for the collection-group equality queries', () => {
    const override = file.fieldOverrides.find(
      (o) => o.collectionGroup === 'smsLog' && o.fieldPath === 'providerMessageId',
    );
    expect(override?.indexes.some((i) => i.queryScope === 'COLLECTION_GROUP')).toBe(true);
  });

  it('has no duplicate indexes', () => {
    const keys = file.indexes.map((i) =>
      JSON.stringify([
        i.collectionGroup,
        i.queryScope,
        i.fields.map((f) => [f.fieldPath, f.order]),
      ]),
    );
    expect(new Set(keys).size).toBe(keys.length);
  });
});
