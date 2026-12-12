import { describe, expect, it } from 'vitest';
import {
  NO_LOCATION_NAMES,
  distributorLocation,
  locationLabel,
  locationOptions,
  parseLocation,
  returnsLocation,
  storeLocation,
  type LocationNames,
} from './stockLocations';

const names: LocationNames = {
  stores: new Map([['s1', 'Main store']]),
  distributors: new Map([
    ['d1', 'Kandy Traders'],
    ['self', 'Acme Ltd'],
  ]),
  vehicles: new Map([['v1', 'WP CAB-1234']]),
};

describe('transit locations', () => {
  it('are parsed, labelled and kept out of the choosable options', () => {
    expect(parseLocation('transit_g1')).toEqual({
      location: 'transit_g1',
      kind: 'transit',
      id: 'g1',
    });
    expect(locationLabel('transit_g1', names)).toBe('In transit');
    const options = locationOptions(names, ['transit_g1', 'store_s1']);
    expect(options.map((option) => option.value)).not.toContain('transit_g1');
  });
});

describe('returns locations', () => {
  it('are parsed, labelled and offered only when they hold stock', () => {
    expect(returnsLocation('d1')).toBe('ret_d1');
    expect(parseLocation('ret_d1')).toEqual({ location: 'ret_d1', kind: 'returns', id: 'd1' });
    expect(parseLocation('ret_')).toBeNull();
    expect(locationLabel('ret_d1', names)).toBe('Market returns');
    expect(locationOptions(names).map((o) => o.value)).not.toContain('ret_d1');
    const options = locationOptions(names, ['ret_d1']);
    expect(options.find((o) => o.value === 'ret_d1')).toMatchObject({
      kind: 'returns',
      label: 'Market returns',
    });
    // after the vehicles, before nothing else that can be picked
    expect(options[options.length - 1]?.value).toBe('ret_d1');
  });
});

describe('parseLocation', () => {
  it('splits prefixed locations and treats the rest as vehicles', () => {
    expect(parseLocation('store_s1')).toEqual({ location: 'store_s1', kind: 'store', id: 's1' });
    expect(parseLocation('dist_self')).toEqual({
      location: 'dist_self',
      kind: 'distributor',
      id: 'self',
    });
    expect(parseLocation('cust_9')?.kind).toBe('customer');
    expect(parseLocation('v1')?.kind).toBe('vehicle');
  });

  it('rejects empty and unsafe values', () => {
    for (const bad of ['', 'store_', 'a/b', null, undefined]) expect(parseLocation(bad)).toBeNull();
  });

  it('builds location strings', () => {
    expect(storeLocation('s1')).toBe('store_s1');
    expect(distributorLocation('self')).toBe('dist_self');
  });
});

describe('locationLabel', () => {
  it('names each kind of location', () => {
    expect(locationLabel('store_s1', names)).toBe('Main store');
    expect(locationLabel('dist_d1', names)).toBe('Kandy Traders');
    expect(locationLabel('dist_self', names)).toBe('Acme Ltd');
    expect(locationLabel('v1', names)).toBe('WP CAB-1234');
    expect(locationLabel('cust_c1', names)).toBe('Customer');
    expect(locationLabel(null, names)).toBe('Outside the system');
  });

  it('falls back when a name is unknown', () => {
    expect(locationLabel('store_zz', NO_LOCATION_NAMES)).toBe('Unknown store');
    expect(locationLabel('dist_self', NO_LOCATION_NAMES)).toBe('Company');
    expect(locationLabel('dist_zz', NO_LOCATION_NAMES)).toBe('Unknown distributor');
    expect(locationLabel('vv', NO_LOCATION_NAMES)).toBe('Unknown vehicle');
  });
});

describe('locationOptions', () => {
  it('lists stores, then distributors, then vehicles, by name', () => {
    expect(locationOptions(names).map((o) => o.value)).toEqual([
      'store_s1',
      'dist_self',
      'dist_d1',
      'v1',
    ]);
  });

  it('adds locations that have stock but no known name, and never customers', () => {
    const options = locationOptions(names, ['store_gone', 'cust_c1', 'store_s1', 'bad/id']);
    expect(options.map((o) => o.value)).toContain('store_gone');
    expect(options.map((o) => o.value)).not.toContain('cust_c1');
    expect(options.filter((o) => o.value === 'store_s1')).toHaveLength(1);
  });
});
