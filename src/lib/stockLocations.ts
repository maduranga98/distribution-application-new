/**
 * Stock locations as the dashboard names them. Mirrors
 * functions/src/stock/locations.ts:
 *   store_{storeId}, dist_{distributorId} (dist_self in direct mode),
 *   transit_{grnId} (goods on the road between a store and a distributor),
 *   ret_{distributorId} (a distributor's market returns area, never sellable),
 *   {vehicleId}, and cust_{customerId} for the customer end of a sale.
 */

import { t } from './i18n';
import { SELF_DISTRIBUTOR_ID } from '../data/constants';

export type LocationKind = 'store' | 'distributor' | 'vehicle' | 'transit' | 'customer' | 'returns';

export type ParsedLocation = { location: string; kind: LocationKind; id: string };

const SAFE_LOCATION = /^[A-Za-z0-9_-]{1,100}$/;

export function storeLocation(storeId: string): string {
  return `store_${storeId}`;
}

export function distributorLocation(distributorId: string): string {
  return `dist_${distributorId}`;
}

/** A distributor's market returns area. */
export function returnsLocation(distributorId: string): string {
  return `ret_${distributorId}`;
}

export function parseLocation(value: string | null | undefined): ParsedLocation | null {
  if (typeof value !== 'string' || !SAFE_LOCATION.test(value)) return null;
  const prefixes: readonly [string, LocationKind][] = [
    ['store_', 'store'],
    ['dist_', 'distributor'],
    ['transit_', 'transit'],
    ['cust_', 'customer'],
    ['ret_', 'returns'],
  ];
  for (const [prefix, kind] of prefixes) {
    if (value.startsWith(prefix)) {
      const id = value.slice(prefix.length);
      return id === '' ? null : { location: value, kind, id };
    }
  }
  return { location: value, kind: 'vehicle', id: value };
}

/** Names of the things a location can point at. */
export type LocationNames = {
  stores: ReadonlyMap<string, string>;
  distributors: ReadonlyMap<string, string>;
  vehicles: ReadonlyMap<string, string>;
};

export const NO_LOCATION_NAMES: LocationNames = {
  stores: new Map(),
  distributors: new Map(),
  vehicles: new Map(),
};

/** A readable name for a location. `null` is the world outside the system (supplier, write-off). */
export function locationLabel(location: string | null, names: LocationNames): string {
  if (location === null || location === '') return t('stock.location.external');
  const parsed = parseLocation(location);
  if (!parsed) return location;
  switch (parsed.kind) {
    case 'store':
      return names.stores.get(parsed.id) ?? t('stock.location.unknownStore');
    case 'distributor':
      return (
        names.distributors.get(parsed.id) ??
        (parsed.id === SELF_DISTRIBUTOR_ID
          ? t('stock.location.self')
          : t('stock.location.unknownDistributor'))
      );
    case 'vehicle':
      return names.vehicles.get(parsed.id) ?? t('stock.location.unknownVehicle');
    case 'transit':
      return t('stock.location.transit');
    case 'customer':
      return t('stock.location.customer');
    case 'returns':
      return t('stock.location.returns');
  }
}

export function locationKindLabel(kind: LocationKind): string {
  switch (kind) {
    case 'store':
      return t('products.stock.type.store');
    case 'distributor':
      return t('products.stock.type.distributor');
    case 'vehicle':
      return t('products.stock.type.vehicle');
    case 'transit':
      return t('stock.location.transit');
    case 'customer':
      return t('stock.location.customer');
    case 'returns':
      return t('stock.location.returns');
  }
}

export type LocationOption = { value: string; label: string; kind: LocationKind };

/**
 * Every place stock can be kept, for a select: stores, then distributors, then
 * vehicles. A returns area (ret_) is offered only when it is in `extra`, because
 * there is one per distributor and most screens never need to pick one.
 */
export function locationOptions(
  names: LocationNames,
  extra: readonly string[] = [],
): LocationOption[] {
  const options: LocationOption[] = [];
  for (const [id, name] of names.stores) {
    options.push({ value: storeLocation(id), label: name, kind: 'store' });
  }
  for (const [id, name] of names.distributors) {
    options.push({ value: distributorLocation(id), label: name, kind: 'distributor' });
  }
  for (const [id, name] of names.vehicles) {
    options.push({ value: id, label: name, kind: 'vehicle' });
  }
  const known = new Set(options.map((option) => option.value));
  for (const location of extra) {
    const parsed = parseLocation(location);
    // Customers and goods in transit are never places to pick for an adjustment or a filter.
    if (!parsed || parsed.kind === 'customer' || parsed.kind === 'transit' || known.has(location)) {
      continue;
    }
    known.add(location);
    options.push({ value: location, label: locationLabel(location, names), kind: parsed.kind });
  }
  const order: Record<LocationKind, number> = {
    store: 0,
    distributor: 1,
    vehicle: 2,
    returns: 3,
    transit: 4,
    customer: 5,
  };
  return options.sort((a, b) => order[a.kind] - order[b.kind] || a.label.localeCompare(b.label));
}
