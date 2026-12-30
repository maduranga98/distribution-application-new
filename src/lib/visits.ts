/**
 * The daily route plan: which shops each rep should visit on a day and which of
 * them they reached. A shop counts as visited when that rep billed it, took a
 * payment from it, or marked it "no sale" that day. Mirrors lib/domain/visits.dart
 * in the rep app.
 */

import { toColomboDate } from './dates';
import { WEEKDAYS, type Route, type Weekday } from './routes';
import { isRecord, readDate, readInt, readText } from './readers';

export type VisitKind = 'billed' | 'collected' | 'noSale';

/** One thing a rep did at a shop on the day. */
export type ShopContact = { repId: string; customerId: string; kind: VisitKind };

export type PlanCustomer = {
  id: string;
  name: string;
  address: string;
  routeId: string;
  routeOrder: number;
  active: boolean;
  createdAt: Date | null;
};

export type Stop = {
  customerId: string;
  name: string;
  address: string;
  routeName: string;
  /** Null while the rep has not reached the shop. */
  visit: VisitKind | null;
};

export type RepDay = {
  repId: string;
  routeNames: string[];
  stops: Stop[];
  visited: number;
};

/** The weekday of a YYYY-MM-DD date. */
export function weekdayOf(date: string): Weekday {
  const day = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return WEEKDAYS[(day + 6) % 7] ?? 'mon';
}

/** Active routes that are visited on the date and have a rep. */
export function routesOn(routes: readonly Route[], date: string): Route[] {
  const day = weekdayOf(date);
  return routes.filter(
    (route) => route.active && route.repIds.length > 0 && route.visitDays.includes(day),
  );
}

export function parsePlanCustomer(id: string, data: unknown): PlanCustomer {
  const source = isRecord(data) ? data : {};
  return {
    id,
    name: readText(source, 'name'),
    address: readText(source, 'address'),
    routeId: readText(source, 'routeId'),
    routeOrder: readInt(source, 'routeOrder', 0),
    active: source.active !== false,
    createdAt: readDate(source, 'createdAt'),
  };
}

const RANK: Record<VisitKind, number> = { billed: 3, collected: 2, noSale: 1 };

/** Shops in visit order: numbered ones first, then the rest by name. */
function byOrder(a: PlanCustomer, b: PlanCustomer): number {
  const left = a.routeOrder > 0 ? a.routeOrder : Number.MAX_SAFE_INTEGER;
  const right = b.routeOrder > 0 ? b.routeOrder : Number.MAX_SAFE_INTEGER;
  return left - right || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

/**
 * One entry per rep with a route on the date. `routes` must be sorted as they
 * should be walked. Shops added after the date are not part of that day.
 */
export function planDay(
  date: string,
  routes: readonly Route[],
  customers: readonly PlanCustomer[],
  contacts: readonly ShopContact[],
): RepDay[] {
  const done = new Map<string, VisitKind>();
  for (const contact of contacts) {
    const key = `${contact.repId}/${contact.customerId}`;
    const current = done.get(key);
    if (!current || RANK[contact.kind] > RANK[current]) done.set(key, contact.kind);
  }

  const shops = new Map<string, PlanCustomer[]>();
  for (const customer of customers) {
    if (!customer.active) continue;
    if (customer.createdAt && toColomboDate(customer.createdAt) > date) continue;
    const list = shops.get(customer.routeId) ?? [];
    list.push(customer);
    shops.set(customer.routeId, list);
  }

  const days = new Map<string, RepDay>();
  for (const route of routesOn(routes, date)) {
    const ordered = [...(shops.get(route.id) ?? [])].sort(byOrder);
    for (const repId of route.repIds) {
      const day = days.get(repId) ?? { repId, routeNames: [], stops: [], visited: 0 };
      day.routeNames.push(route.name);
      for (const shop of ordered) {
        const visit = done.get(`${repId}/${shop.id}`) ?? null;
        day.stops.push({
          customerId: shop.id,
          name: shop.name,
          address: shop.address,
          routeName: route.name,
          visit,
        });
        if (visit) day.visited += 1;
      }
      days.set(repId, day);
    }
  }
  return [...days.values()];
}
