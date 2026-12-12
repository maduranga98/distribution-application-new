import {
  type LocationNames,
  type LocationOption,
  locationOptions,
  parseLocation,
  returnsLocation,
} from '../../lib/stockLocations';

/**
 * The places stock may be adjusted or counted. Owner and manager choose any
 * store, warehouse or vehicle. A distributor (`ownId`) gets only its own
 * warehouse, its market returns area and its own vehicles, the same list the
 * rules accept.
 */
export function stockLocationChoices(names: LocationNames, ownId: string | null): LocationOption[] {
  if (ownId === null) return locationOptions(names);
  return locationOptions(names, [returnsLocation(ownId)]).filter((option) => {
    const parsed = parseLocation(option.value);
    if (!parsed) return false;
    if (parsed.kind === 'distributor' || parsed.kind === 'returns') return parsed.id === ownId;
    return parsed.kind === 'vehicle';
  });
}
