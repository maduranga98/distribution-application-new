/**
 * The daily route plan: which shops each rep should visit on a day and which of
 * them they reached. A shop counts as visited when that rep billed it, took a
 * payment from it, or marked it "no sale" that day. The rep app also records
 * where the phone was (the GPS proof). Mirrors lib/domain/visits.dart there.
 */

import { toColomboDate } from './dates';
import { WEEKDAYS, type Route, type Weekday } from './routes';
import { isRecord, readDate, readInt, readText } from './readers';

export type VisitKind = 'billed' | 'collected' | 'noSale';

/** How far from the shop still counts as being there. */
export const AT_SHOP_METRES = 200;

/** 'new_shop' is set by the app for a shop added on the road. */
export const NO_SALE_REASONS = [
  'closed',
  'has_stock',
  'no_money',
  'owner_away',
  'other',
  'new_shop',
] as const;
export type NoSaleReason = (typeof NO_SALE_REASONS)[number];

export type GeoPoint = { lat: number; lng: number; accuracy: number };

/** Where the rep's phone was when the shop was reached; null when it could not say. */
export type VisitProof = { location: GeoPoint | null };

/** One thing a rep did, or recorded, at a shop on the day. */
export type ShopContact = {
  repId: string;
  customerId: string;
  /** Null for a record that only proves a sale: the bill or payment counts the visit. */
  kind: VisitKind | null;
  reason?: NoSaleReason | null;
  proof?: VisitProof;
};

/** What the GPS reading says: at the shop, away from it, or nothing to compare. */
export type GpsCheck =
  | { status: 'at' }
  | { status: 'away'; metres: number }
  | { status: 'noLocation' }
  | { status: 'noShopLocation' };

export type PlanCustomer = {
  id: string;
  name: string;
  address: string;
  routeId: string;
  routeOrder: number;
  latitude: number | null;
  longitude: number | null;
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
  /** Why nothing was sold, for a visit with no sale. */
  reason: NoSaleReason | null;
  /** Null when the app recorded no proof (not reached, or an older app). */
  gps: GpsCheck | null;
};

export type RepDay = {
  repId: string;
  routeNames: string[];
  stops: Stop[];
  visited: number;
  /** Shops marked from away, or with no position from the phone. */
  unproven: number;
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

/** Metres between two points on the earth. */
export function metresBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const a =
    Math.sin(radians(lat2 - lat1) / 2) ** 2 +
    Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(radians(lng2 - lng1) / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.sqrt(a)));
}

/** A reading gets the benefit of its own error before the rep is called away. */
export function checkGps(
  shop: Pick<PlanCustomer, 'latitude' | 'longitude'>,
  proof: VisitProof,
): GpsCheck {
  const at = proof.location;
  if (!at) return { status: 'noLocation' };
  if (shop.latitude === null || shop.longitude === null) return { status: 'noShopLocation' };
  const metres = metresBetween(shop.latitude, shop.longitude, at.lat, at.lng);
  return metres - at.accuracy > AT_SHOP_METRES ? { status: 'away', metres } : { status: 'at' };
}

function readPoint(value: unknown): GeoPoint | null {
  if (!isRecord(value)) return null;
  const { lat, lng, accuracy } = value;
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  return { lat, lng, accuracy: typeof accuracy === 'number' ? accuracy : 0 };
}

/** A `visits` document. One without an outcome is a visit with no sale. */
export function parseVisitRecord(_id: string, data: unknown): ShopContact {
  const source = isRecord(data) ? data : {};
  const reason = NO_SALE_REASONS.find((item) => item === source.reason) ?? null;
  return {
    repId: readText(source, 'repId'),
    customerId: readText(source, 'customerId'),
    kind: source.outcome === 'sale' ? null : 'noSale',
    reason,
    proof: { location: readPoint(source.location) },
  };
}

function readCoordinate(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function parsePlanCustomer(id: string, data: unknown): PlanCustomer {
  const source = isRecord(data) ? data : {};
  return {
    id,
    name: readText(source, 'name'),
    address: readText(source, 'address'),
    routeId: readText(source, 'routeId'),
    routeOrder: readInt(source, 'routeOrder', 0),
    latitude: readCoordinate(source.latitude),
    longitude: readCoordinate(source.longitude),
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
  const records = new Map<string, ShopContact>();
  for (const contact of contacts) {
    const key = `${contact.repId}/${contact.customerId}`;
    if (contact.proof) records.set(key, contact);
    if (!contact.kind) continue;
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
      const day = days.get(repId) ?? {
        repId,
        routeNames: [],
        stops: [],
        visited: 0,
        unproven: 0,
      };
      day.routeNames.push(route.name);
      for (const shop of ordered) {
        const key = `${repId}/${shop.id}`;
        const visit = done.get(key) ?? null;
        const record = visit ? records.get(key) : undefined;
        const gps = record?.proof ? checkGps(shop, record.proof) : null;
        if (gps?.status === 'away' || gps?.status === 'noLocation') day.unproven += 1;
        day.stops.push({
          customerId: shop.id,
          name: shop.name,
          address: shop.address,
          routeName: route.name,
          visit,
          reason: visit === 'noSale' ? (record?.reason ?? null) : null,
          gps,
        });
        if (visit) day.visited += 1;
      }
      days.set(repId, day);
    }
  }
  return [...days.values()];
}
