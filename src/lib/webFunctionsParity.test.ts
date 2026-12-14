/**
 * The web app and the Cloud Functions each carry a copy of a few small
 * vocabularies (they are built separately and cannot import each other at
 * runtime). These tests fail when one side changes without the other.
 */
import { describe, expect, it } from 'vitest';
import { MOVEMENT_TYPES as FN_MOVEMENT_TYPES } from '../../functions/src/stock/movement';
import { parseLocation as fnParse } from '../../functions/src/stock/locations';
import {
  ADJUSTMENT_TYPES as FN_ADJUSTMENT_TYPES,
  PAYMENT_STATUSES as FN_PAYMENT_STATUSES,
} from '../../functions/src/finance/model';
import { ADJUSTMENT_TYPES as WEB_ADJUSTMENT_TYPES } from './financeSources';
import { PAYMENT_STATUSES as WEB_PAYMENT_STATUSES } from './payments';
import { MOVEMENT_TYPES as WEB_MOVEMENT_TYPES } from './stock';
import { parseLocation as webParse } from './stockLocations';

const LOCATIONS: unknown[] = [
  'store_main',
  'store_',
  'dist_d1',
  'dist_',
  'transit_grn1',
  'transit_',
  'cust_c9',
  'cust_',
  'ret_d1',
  'ret_',
  'veh1',
  'vehicle-2',
  'store_a_b',
  '',
  ' ',
  'a/b',
  'a b',
  '../x',
  'ret_d1/extra',
  null,
  undefined,
  42,
  {},
];

describe('web and functions agree', () => {
  it.each(LOCATIONS.map((value) => [JSON.stringify(value) ?? 'undefined', value]))(
    'parseLocation(%s)',
    (_label, value) => {
      expect(webParse(value as string | null | undefined)).toEqual(fnParse(value));
    },
  );

  it('parses every prefix to its own kind', () => {
    const kinds = ['store_x', 'dist_x', 'transit_x', 'cust_x', 'ret_x', 'veh'].map(
      (value) => webParse(value)?.kind,
    );
    expect(kinds).toEqual(['store', 'distributor', 'transit', 'customer', 'returns', 'vehicle']);
  });

  it('MOVEMENT_TYPES', () => {
    expect([...WEB_MOVEMENT_TYPES]).toEqual([...FN_MOVEMENT_TYPES]);
  });

  it('ADJUSTMENT_TYPES (the full vocabulary in financeSources)', () => {
    expect([...WEB_ADJUSTMENT_TYPES]).toEqual([...FN_ADJUSTMENT_TYPES]);
  });

  it('PAYMENT_STATUSES', () => {
    expect([...WEB_PAYMENT_STATUSES]).toEqual([...FN_PAYMENT_STATUSES]);
  });
});
