import { t, type MessageKey } from '../../lib/i18n';

type Located = { locationType: string; locationId: string };

export type LocationNames = {
  stores: ReadonlyMap<string, string>;
  distributors: ReadonlyMap<string, string>;
};

/** A readable name for a stock location, falling back to its id. */
export function locationName(item: Located, names: LocationNames): string {
  const found =
    item.locationType === 'store'
      ? names.stores.get(item.locationId)
      : item.locationType === 'distributor'
        ? names.distributors.get(item.locationId)
        : undefined;
  return found ?? item.locationId;
}

export function locationTypeLabel(type: string): string {
  return type === 'store' || type === 'distributor' || type === 'vehicle' || type === 'returns'
    ? t(`products.stock.type.${type}` as MessageKey)
    : type;
}
