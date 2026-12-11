import { describe, expect, it } from 'vitest';
import {
  catalogNameSchema,
  findNameConflict,
  nameLookup,
  parseCatalogItem,
  selectableItems,
} from './catalog';

const items = [
  parseCatalogItem('c1', { name: 'Tea', active: true }),
  parseCatalogItem('c2', { name: 'Coffee', active: false }),
  parseCatalogItem('c3', { name: 'Biscuits' }),
];

describe('catalog', () => {
  it('reads items and defaults to active', () => {
    expect(items[2]).toEqual({ id: 'c3', name: 'Biscuits', active: true });
  });

  it('finds a duplicate name without case or spacing', () => {
    expect(findNameConflict('  tea ', items, null)?.id).toBe('c1');
    expect(findNameConflict('tea', items, 'c1')).toBeNull();
    expect(findNameConflict('Juice', items, null)).toBeNull();
  });

  it('offers active items and the one currently used', () => {
    expect(selectableItems(items, '').map((item) => item.name)).toEqual(['Biscuits', 'Tea']);
    expect(selectableItems(items, 'c2').map((item) => item.name)).toEqual([
      'Biscuits',
      'Coffee',
      'Tea',
    ]);
  });

  it('validates names', () => {
    expect(catalogNameSchema.safeParse(' Tea ').success).toBe(true);
    expect(catalogNameSchema.safeParse('  ').success).toBe(false);
    expect(catalogNameSchema.safeParse('x'.repeat(61)).success).toBe(false);
  });

  it('looks names up by id', () => {
    expect(nameLookup(items).get('c1')).toBe('Tea');
  });
});
