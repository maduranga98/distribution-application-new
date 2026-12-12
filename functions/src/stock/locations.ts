/**
 * Stock locations are plain strings:
 *   store_{storeId}              a company store
 *   dist_{distributorId}         a distributor's warehouse (dist_self in direct mode)
 *   transit_{grnId}              goods on the road between a store and a distributor (GRN)
 *   ret_{distributorId}          a distributor's market returns area: tracked, never sellable
 *   {vehicleId}                  a vehicle (any id without a known prefix)
 *   cust_{customerId}            a customer: the far end of a sale or a return
 *
 * Stores, distributors and vehicles hold stock and have balances. A customer,
 * or no location at all (supplier, write-off, opening stock), is outside the
 * system: movements to or from it change only the tracked side.
 */

export type LocationKind = 'store' | 'distributor' | 'vehicle' | 'transit' | 'customer' | 'returns';

export type ParsedLocation = {
  /** The full location string, e.g. 'store_abc'. */
  location: string;
  kind: LocationKind;
  /** The id after the prefix; the vehicle id for a vehicle. */
  id: string;
};

const SAFE_LOCATION = /^[A-Za-z0-9_-]{1,100}$/;

export function storeLocation(storeId: string): string {
  return `store_${storeId}`;
}

export function distributorLocation(distributorId: string): string {
  return `dist_${distributorId}`;
}

/** The in-transit location of one GRN: stock between the store and the distributor. */
export function transitLocation(grnId: string): string {
  return `transit_${grnId}`;
}

/** A distributor's market returns area: goods back from the market, not yet resolved. */
export function returnsLocation(distributorId: string): string {
  return `ret_${distributorId}`;
}

export function customerLocation(customerId: string): string {
  return `cust_${customerId}`;
}

/** Splits a location string; null when it is empty, unsafe or has an empty id. */
export function parseLocation(value: unknown): ParsedLocation | null {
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

/** Whether a location keeps a balance. */
export function isTracked(location: ParsedLocation): boolean {
  return location.kind !== 'customer';
}

/** Document id of a balance: {location}_{productId}. */
export function balanceId(location: string, productId: string): string {
  return `${location}_${productId}`;
}

/**
 * The distributor a balance belongs to, used to scope who may read it.
 * A store belongs to none, a distributor warehouse to itself, and a vehicle to
 * the distributor named on the movement (or looked up from the vehicle). Goods
 * in transit belong to the distributor named on the GRN's movements. A returns
 * area belongs to the distributor in its id.
 */
export function balanceDistributorId(
  location: ParsedLocation,
  movementDistributorId: string | null,
): string | null {
  if (location.kind === 'store') return null;
  if (location.kind === 'distributor' || location.kind === 'returns') return location.id;
  return movementDistributorId;
}
