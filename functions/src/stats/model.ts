import { intOr, textOf } from '../billing/plan';
import { colomboDateOf, isSafeId, readPayment } from '../finance/model';
import { colomboToday } from '../orders/billing';
import { MAX_INVOICE_LINES, MAX_QUANTITY } from '../stock/limits';
import { MOVEMENT_TYPES } from '../stock/movement';

/**
 * The pure part of the dashboard statistics: what each business event adds to
 * the precomputed dailyStats documents. Nothing here touches Firestore, so it
 * is unit tested; apply.ts writes the result in one transaction per event.
 *
 * Money is integer LKR cents, quantities are base units.
 *
 * companies/{companyId}/dailyStats/{date}_{scope}
 *   scope 'company'        every distributor
 *   scope 'd_{distributorId}'  one distributor (also 'd_self' in direct mode)
 *   scope 'r_{repId}'      one rep
 * Each document holds flat totals plus maps keyed by distributor, product, rep,
 * route and stock movement type (company: all maps; distributor: all but
 * byDistributor; rep: byProduct and byRoute). All values are counters.
 */

export const SCOPE_TYPES = ['company', 'distributor', 'rep'] as const;
export type ScopeType = (typeof SCOPE_TYPES)[number];

export const MAP_NAMES = ['byDistributor', 'byProduct', 'byRep', 'byRoute', 'byMovement'] as const;
export type MapName = (typeof MAP_NAMES)[number];

/** Which maps each kind of document carries. */
export const SCOPE_MAPS: Record<ScopeType, readonly MapName[]> = {
  company: MAP_NAMES,
  distributor: ['byProduct', 'byRep', 'byRoute', 'byMovement'],
  rep: ['byProduct', 'byRoute'],
};

export type Counters = Record<string, number>;

export type StatDelta = {
  totals: Counters;
  maps: Record<MapName, Record<string, Counters>>;
};

export function emptyDelta(): StatDelta {
  return {
    totals: {},
    maps: { byDistributor: {}, byProduct: {}, byRep: {}, byRoute: {}, byMovement: {} },
  };
}

function bump(counters: Counters, key: string, amount: number): void {
  if (amount === 0) return;
  counters[key] = (counters[key] ?? 0) + amount;
}

export function addTotal(delta: StatDelta, key: string, amount: number): void {
  bump(delta.totals, key, amount);
}

export function addEntry(
  delta: StatDelta,
  map: MapName,
  id: string,
  key: string,
  amount: number,
): void {
  if (amount === 0 || id === '') return;
  const entries = delta.maps[map];
  const entry = entries[id] ?? {};
  entries[id] = entry;
  bump(entry, key, amount);
}

export function isEmptyDelta(delta: StatDelta): boolean {
  return (
    Object.keys(delta.totals).length === 0 &&
    MAP_NAMES.every((name) => Object.keys(delta.maps[name]).length === 0)
  );
}

/** Every counter with its sign flipped, to take an event back out. */
export function negateDelta(delta: StatDelta): StatDelta {
  const out = emptyDelta();
  for (const [key, value] of Object.entries(delta.totals)) out.totals[key] = -value;
  for (const name of MAP_NAMES) {
    for (const [id, entry] of Object.entries(delta.maps[name])) {
      const flipped: Counters = {};
      for (const [key, value] of Object.entries(entry)) flipped[key] = -value;
      out.maps[name][id] = flipped;
    }
  }
  return out;
}

function isCounters(value: unknown): value is Counters {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.values(value).every((item) => typeof item === 'number' && Number.isSafeInteger(item))
  );
}

/** Reads a delta kept on a marker document; anything malformed is dropped. */
export function readDelta(value: unknown): StatDelta {
  const out = emptyDelta();
  if (typeof value !== 'object' || value === null) return out;
  const source = value as Record<string, unknown>;
  if (isCounters(source.totals)) out.totals = { ...source.totals };
  const maps = source.maps;
  if (typeof maps !== 'object' || maps === null) return out;
  for (const name of MAP_NAMES) {
    const entries = (maps as Record<string, unknown>)[name];
    if (typeof entries !== 'object' || entries === null) continue;
    for (const [id, entry] of Object.entries(entries)) {
      if (isSafeId(id) && isCounters(entry)) out.maps[name][id] = { ...entry };
    }
  }
  return out;
}

// ------------------------------------------------------------------- scopes

export type StatScope = { type: ScopeType; id: string; key: string };

export function scopeKey(type: ScopeType, id: string): string {
  if (type === 'company') return 'company';
  return `${type === 'distributor' ? 'd' : 'r'}_${id}`;
}

/** The documents an event with this distributor and rep is counted in. */
export function scopesOf(distributorId: string, repId: string): StatScope[] {
  const scopes: StatScope[] = [{ type: 'company', id: '', key: 'company' }];
  if (isSafeId(distributorId)) {
    scopes.push({ type: 'distributor', id: distributorId, key: scopeKey('distributor', distributorId) });
  }
  if (isSafeId(repId)) scopes.push({ type: 'rep', id: repId, key: scopeKey('rep', repId) });
  return scopes;
}

export function statsDocId(date: string, key: string): string {
  return `${date}_${key}`;
}

/**
 * The merge document for one scope: identity fields plus every counter turned
 * into `increment(n)`. Maps this kind of document does not carry are left out.
 * `increment` is passed in so this stays free of the Admin SDK.
 */
export function toWrite<T>(
  scope: StatScope,
  date: string,
  distributorId: string,
  delta: StatDelta,
  increment: (amount: number) => T,
): Record<string, unknown> {
  const write: Record<string, unknown> = {
    date,
    scope: scope.key,
    scopeType: scope.type,
    scopeId: scope.id,
    distributorId: scope.type === 'company' ? '' : distributorId,
  };
  for (const [key, value] of Object.entries(delta.totals)) write[key] = increment(value);
  for (const name of SCOPE_MAPS[scope.type]) {
    const entries = delta.maps[name];
    const ids = Object.keys(entries);
    if (ids.length === 0) continue;
    const map: Record<string, Record<string, T>> = {};
    for (const id of ids) {
      const counters: Record<string, T> = {};
      for (const [key, value] of Object.entries(entries[id] ?? {})) counters[key] = increment(value);
      map[id] = counters;
    }
    write[name] = map;
  }
  return write;
}

// -------------------------------------------------------------------- plans

export type StatsPlan = {
  /** YYYY-MM-DD in Colombo. */
  date: string;
  distributorId: string;
  repId: string;
  delta: StatDelta;
};

export type PlanResult = { ok: true; plan: StatsPlan } | { ok: false; reason: string };

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Largest single amount accepted, in cents (the finance functions use the same). */
const MAX_AMOUNT = 100_000_000_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeIdOf(value: unknown): string {
  return isSafeId(value) ? value : '';
}

/** The Colombo date of an explicit date field, else of a timestamp, else `fallback`. */
function dateOf(explicit: unknown, created: unknown, fallback: string): string {
  const text = textOf(explicit);
  if (DATE_ONLY.test(text)) return text;
  return colomboDateOf(created) || fallback;
}

/** The cents of one invoice line: its total, else price × quantity less its discount. */
export function lineAmount(row: Record<string, unknown>, qty: number): number {
  const total = row.lineTotal;
  if (typeof total === 'number' && Number.isSafeInteger(total) && total >= 0) return total;
  const price = intOr(row.unitPrice, 0);
  const discount = intOr(row.lineDiscount, 0);
  return Math.max(0, price * qty - discount);
}

/** Adds each product's quantity and value, sold or given back. */
function addProducts(delta: StatDelta, value: unknown, sold: boolean): void {
  const lines: unknown[] = Array.isArray(value) ? value : [];
  for (const line of lines.slice(0, MAX_INVOICE_LINES)) {
    if (!isRecord(line)) continue;
    const productId = safeIdOf(line.productId);
    const qty = line.qty;
    if (productId === '' || typeof qty !== 'number' || !Number.isSafeInteger(qty)) continue;
    if (qty < 1 || qty > MAX_QUANTITY) continue;
    addEntry(delta, 'byProduct', productId, sold ? 'qty' : 'returnQty', qty);
    addEntry(delta, 'byProduct', productId, sold ? 'sales' : 'returns', lineAmount(line, qty));
  }
}

/**
 * What a new invoice adds. Handles rep sales and returns (counted for the shop
 * sales figures) and company bills to distributors (type 'distributor_sale',
 * counted as `billed`). Any other type is not counted.
 *
 * Rep invoice fields read: type, distributorId, repId (else createdBy), routeId,
 * total (or totals.total), paymentType ('cash' | 'credit'; without it a fully
 * paid invoice counts as cash), paidAmount, issueDate or date, createdAt, and
 * lines [{ productId, qty, lineTotal | unitPrice, lineDiscount }], and on a
 * sale with returns itemsTotal, returnTotal and returnLines.
 */
export function planInvoiceStats(data: Record<string, unknown> | undefined, now = new Date()): PlanResult {
  const source = data ?? {};
  const type = source.type;
  if (type !== 'sale' && type !== 'return' && type !== 'distributor_sale') {
    return { ok: false, reason: 'not_counted' };
  }
  const distributorId = safeIdOf(source.distributorId);
  if (distributorId === '') return { ok: false, reason: 'invalid_distributor' };

  const totals = isRecord(source.totals) ? source.totals : {};
  const raw = type === 'distributor_sale' ? totals.total : (source.total ?? totals.total);
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 0 || raw > MAX_AMOUNT) {
    return { ok: false, reason: 'invalid_total' };
  }
  const total = raw;
  const date = dateOf(source.issueDate ?? source.date, source.createdAt, colomboToday(now));
  const delta = emptyDelta();

  if (type === 'distributor_sale') {
    addTotal(delta, 'billed', total);
    addTotal(delta, 'billedCount', 1);
    addEntry(delta, 'byDistributor', distributorId, 'billed', total);
    addEntry(delta, 'byDistributor', distributorId, 'billedCount', 1);
    return { ok: true, plan: { date, distributorId, repId: '', delta } };
  }

  const repId = safeIdOf(source.repId) || safeIdOf(source.createdBy);
  const routeId = safeIdOf(source.routeId);
  const isSale = type === 'sale';
  const paid = intOr(source.paidAmount, 0);
  const paymentType = source.paymentType;
  const cash = paymentType === 'cash' || (paymentType !== 'credit' && total > 0 && paid >= total);

  // A bill with returns on it counts its items as sold and the goods given back
  // as a return; market returns are counted from their own document.
  const itemsTotal = isSale ? Math.max(total, intOr(source.itemsTotal, total)) : total;
  const givenBack = isSale ? Math.max(0, intOr(source.returnTotal, 0)) : 0;
  const counters: Counters = isSale
    ? {
        sales: itemsTotal,
        salesCount: 1,
        ...(cash ? { cashSales: itemsTotal } : { creditSales: itemsTotal }),
        ...(givenBack > 0 ? { returns: givenBack, returnsCount: 1 } : {}),
      }
    : { returns: total, returnsCount: 1 };
  for (const [key, value] of Object.entries(counters)) {
    addTotal(delta, key, value);
    addEntry(delta, 'byDistributor', distributorId, key, value);
    addEntry(delta, 'byRep', repId, key, value);
    addEntry(delta, 'byRoute', routeId, key, value);
  }

  addProducts(delta, source.lines, isSale);
  if (isSale) addProducts(delta, source.returnLines, false);
  return { ok: true, plan: { date, distributorId, repId, delta } };
}

/** True when a bill's status says it has been cancelled. */
export function isCancelledStatus(value: unknown): boolean {
  return ['cancelled', 'canceled', 'void', 'voided'].includes(textOf(value).toLowerCase());
}

/**
 * What a new payment adds. A shop's payment is a collection (split by method);
 * a distributor's payment to the company is counted as `distributorPayments`.
 * A payment that is not effective (bounced, cancelled) adds nothing.
 */
export function planPaymentStats(data: Record<string, unknown> | undefined, now = new Date()): PlanResult {
  const parsed = readPayment(data);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };
  const facts = parsed.facts;
  if (facts.status === 'bounced' || facts.status === 'cancelled') {
    return { ok: false, reason: 'not_effective' };
  }
  const source = data ?? {};
  const date = dateOf(source.date, source.createdAt, colomboToday(now));
  const delta = emptyDelta();

  if (facts.type === 'distributor') {
    addTotal(delta, 'distributorPayments', facts.amount);
    addEntry(delta, 'byDistributor', facts.distributorId, 'distributorPayments', facts.amount);
    return { ok: true, plan: { date, distributorId: facts.distributorId, repId: '', delta } };
  }

  const repId = safeIdOf(source.repId);
  const method =
    facts.method === 'cash'
      ? 'collectionsCash'
      : facts.method === 'cheque'
        ? 'collectionsCheque'
        : 'collectionsBank';
  const counters: Counters = { collections: facts.amount, collectionsCount: 1, [method]: facts.amount };
  for (const [key, value] of Object.entries(counters)) {
    addTotal(delta, key, value);
    addEntry(delta, 'byDistributor', facts.distributorId, key, value);
    addEntry(delta, 'byRep', repId, key, value);
  }
  return { ok: true, plan: { date, distributorId: facts.distributorId, repId, delta } };
}

/** One rep present on one day: attendance counts rep-days, however many check-ins there were. */
export function planAttendanceStats(data: Record<string, unknown> | undefined, now = new Date()): PlanResult {
  const source = data ?? {};
  const repId = safeIdOf(source.repId);
  const distributorId = safeIdOf(source.distributorId);
  if (repId === '') return { ok: false, reason: 'invalid_rep' };
  if (distributorId === '') return { ok: false, reason: 'invalid_distributor' };
  const date = dateOf(source.date, source.createdAt, colomboToday(now));
  const delta = emptyDelta();
  addTotal(delta, 'attendance', 1);
  addEntry(delta, 'byRep', repId, 'attendance', 1);
  addEntry(delta, 'byDistributor', distributorId, 'attendance', 1);
  return { ok: true, plan: { date, distributorId, repId, delta } };
}

/** The marker id of one rep-day of attendance. */
export function attendanceMarkerId(date: string, repId: string): string {
  return `att_${date}_${repId}`;
}

// ---------------------------------------------------------------------- sms

export const SMS_MILESTONES = ['created', 'sent', 'delivered', 'failed'] as const;
export type SmsMilestone = (typeof SMS_MILESTONES)[number];

/** The milestones a message has reached, by its status. */
export function smsMilestonesFor(status: unknown): SmsMilestone[] {
  switch (status) {
    case 'queued':
      return ['created'];
    case 'sent':
      return ['created', 'sent'];
    case 'delivered':
      return ['created', 'sent', 'delivered'];
    case 'failed':
      return ['created', 'failed'];
    default:
      return [];
  }
}

export function smsMarkerId(smsId: string, milestone: SmsMilestone): string {
  return `sms_${smsId}_${milestone}`;
}

/** What one message reaching one milestone adds. Counted on the day it was created. */
export function planSmsStats(
  data: Record<string, unknown> | undefined,
  milestones: readonly SmsMilestone[],
  now = new Date(),
): PlanResult {
  const source = data ?? {};
  const distributorId = safeIdOf(source.distributorId);
  const date = colomboDateOf(source.createdAt) || colomboToday(now);
  const delta = emptyDelta();
  const parts = Math.max(1, intOr(source.parts, 1));
  const cost = Math.max(0, intOr(source.cost, 0));
  for (const milestone of milestones) {
    const counters: Counters =
      milestone === 'created'
        ? { smsMessages: 1, smsParts: parts }
        : milestone === 'sent'
          ? { smsSent: 1, smsCost: cost }
          : milestone === 'delivered'
            ? { smsDelivered: 1 }
            : { smsFailed: 1 };
    for (const [key, value] of Object.entries(counters)) {
      addTotal(delta, key, value);
      addEntry(delta, 'byDistributor', distributorId, key, value);
    }
  }
  return { ok: true, plan: { date, distributorId, repId: '', delta } };
}

// ----------------------------------------------------------- stock movements

/** One stock movement by type: how many and how many units. Counted on the day it was made. */
export function planMovementStats(data: Record<string, unknown> | undefined, now = new Date()): PlanResult {
  const source = data ?? {};
  const type = source.type;
  const qty = source.qty;
  if (typeof type !== 'string' || !(MOVEMENT_TYPES as readonly string[]).includes(type)) {
    return { ok: false, reason: 'unknown_type' };
  }
  if (typeof qty !== 'number' || !Number.isSafeInteger(qty) || qty < 1 || qty > MAX_QUANTITY) {
    return { ok: false, reason: 'invalid_qty' };
  }
  const distributorId = safeIdOf(source.distributorId);
  const delta = emptyDelta();
  addEntry(delta, 'byMovement', type, 'moves', 1);
  addEntry(delta, 'byMovement', type, 'qty', qty);
  return {
    ok: true,
    plan: { date: colomboDateOf(source.createdAt) || colomboToday(now), distributorId, repId: '', delta },
  };
}

// ------------------------------------------------------------ shop visits

/** The marker id of one rep visiting one shop on one day. */
export function shopVisitMarkerId(date: string, repId: string, customerId: string): string {
  return `vis_${date}_${repId}_${customerId}`;
}

/**
 * A shop a rep billed on a day counts as one visit (`shopVisits`, in shop-days),
 * however many invoices the visit produced. Only sales with a customer count.
 */
export function planShopVisitStats(
  data: Record<string, unknown> | undefined,
  now = new Date(),
): PlanResult {
  const source = data ?? {};
  if (source.type !== 'sale') return { ok: false, reason: 'not_counted' };
  const distributorId = safeIdOf(source.distributorId);
  const repId = safeIdOf(source.repId) || safeIdOf(source.createdBy);
  const customerId = safeIdOf(source.customerId);
  if (distributorId === '' || repId === '' || customerId === '') {
    return { ok: false, reason: 'no_shop' };
  }
  const date = dateOf(source.issueDate ?? source.date, source.createdAt, colomboToday(now));
  const delta = emptyDelta();
  addTotal(delta, 'shopVisits', 1);
  addEntry(delta, 'byRep', repId, 'shopVisits', 1);
  addEntry(delta, 'byDistributor', distributorId, 'shopVisits', 1);
  return { ok: true, plan: { date, distributorId, repId, delta } };
}

// ------------------------------------------------------------ market returns

/** The marker id of one market return: it is counted once, on the day it was collected. */
export function marketReturnMarkerId(returnNo: string): string {
  return `mret_${returnNo}`;
}

/**
 * What a collected market return adds: `marketReturnValue` (its totalAtPrice, in
 * cents) and `marketReturnCount`, in the company, distributor and rep documents.
 * Market returns are kept apart from `returns` (rep sales returns on invoices) so
 * the monthly report can show both. Fields read: distributorId, repId, date or
 * createdAt, totalAtPrice (else the lines' qty × unitPrice).
 */
export function planMarketReturnStats(
  data: Record<string, unknown> | undefined,
  now = new Date(),
): PlanResult {
  const source = data ?? {};
  const distributorId = safeIdOf(source.distributorId);
  if (distributorId === '') return { ok: false, reason: 'invalid_distributor' };
  const declared = source.totalAtPrice;
  let value = 0;
  if (typeof declared === 'number' && Number.isSafeInteger(declared) && declared >= 0) {
    value = declared;
  } else if (Array.isArray(source.lines)) {
    for (const line of source.lines.slice(0, MAX_INVOICE_LINES) as unknown[]) {
      if (!isRecord(line)) continue;
      const qty = line.qty;
      const price = line.unitPrice;
      if (typeof qty !== 'number' || !Number.isSafeInteger(qty) || qty < 1) continue;
      if (typeof price !== 'number' || !Number.isSafeInteger(price) || price < 0) continue;
      value += qty * price;
    }
  }
  if (value > MAX_AMOUNT) return { ok: false, reason: 'invalid_total' };
  if (value === 0) return { ok: false, reason: 'no_value' };
  const repId = safeIdOf(source.repId);
  const date = dateOf(source.date, source.createdAt, colomboToday(now));
  const delta = emptyDelta();
  const counters: Counters = { marketReturnValue: value, marketReturnCount: 1 };
  for (const [key, amount] of Object.entries(counters)) {
    addTotal(delta, key, amount);
    addEntry(delta, 'byDistributor', distributorId, key, amount);
    addEntry(delta, 'byRep', repId, key, amount);
  }
  return { ok: true, plan: { date, distributorId, repId, delta } };
}

// ------------------------------------------------------------ running totals

/** What the balance triggers add to statsTotals, per distributor and for the whole company. */
export type BalanceChange = { distributorId: string; shop: number; distributor: number };

/**
 * Turns one customer document change into balance changes. A customer that
 * moved to another distributor is taken off the old one and put on the new one.
 */
export function customerBalanceChanges(
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown> | undefined,
): BalanceChange[] {
  const oldBalance = before ? intOr(before.balance, 0) : 0;
  const newBalance = after ? intOr(after.balance, 0) : 0;
  const oldDistributor = before ? safeIdOf(before.distributorId) : '';
  const newDistributor = after ? safeIdOf(after.distributorId) : '';
  if (oldDistributor === newDistributor) {
    const change = newBalance - oldBalance;
    return change === 0 ? [] : [{ distributorId: newDistributor, shop: change, distributor: 0 }];
  }
  const changes: BalanceChange[] = [];
  if (oldBalance !== 0) changes.push({ distributorId: oldDistributor, shop: -oldBalance, distributor: 0 });
  if (newBalance !== 0) changes.push({ distributorId: newDistributor, shop: newBalance, distributor: 0 });
  return changes;
}

/** A distributor's own balance (what it owes the company) changing. */
export function distributorBalanceChanges(
  distributorId: string,
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown> | undefined,
): BalanceChange[] {
  if (!isSafeId(distributorId)) return [];
  const change = (after ? intOr(after.balance, 0) : 0) - (before ? intOr(before.balance, 0) : 0);
  return change === 0 ? [] : [{ distributorId, shop: 0, distributor: change }];
}

export function totalsDocId(distributorId: string): string {
  return distributorId === '' ? 'company' : scopeKey('distributor', distributorId);
}

// -------------------------------------------------------------------- dates

/** The date before `date` (YYYY-MM-DD), by calendar. */
export function previousDay(date: string): string {
  if (!DATE_ONLY.test(date)) throw new RangeError(`Invalid date: ${date}`);
  return new Date(Date.parse(`${date}T00:00:00.000Z`) - 86_400_000).toISOString().slice(0, 10);
}
