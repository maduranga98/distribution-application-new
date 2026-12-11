import { describe, expect, it } from 'vitest';
import {
  deactivateBlocker,
  emptyStoreValues,
  filterStores,
  findStoreConflicts,
  parseStore,
  selectableStores,
  sortStores,
  storeSchema,
  toStoredStore,
  type Store,
} from './stores';

function store(id: string, patch: Partial<Store> = {}): Store {
  return {
    ...parseStore(id, { name: `Store ${id}`, code: id.toUpperCase(), active: true }),
    ...patch,
  };
}

describe('storeSchema', () => {
  const valid = {
    name: ' Depot ',
    code: ' dep-1 ',
    address: ' Galle ',
    managerUid: '',
    active: true,
  };

  it('trims, and upper-cases the code', () => {
    const result = storeSchema.safeParse(valid);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toMatchObject({ name: 'Depot', code: 'DEP-1', address: 'Galle' });
    }
  });

  it('requires a name and a well-formed code', () => {
    expect(storeSchema.safeParse({ ...valid, name: ' ' }).success).toBe(false);
    expect(storeSchema.safeParse({ ...valid, code: '' }).success).toBe(false);
    expect(storeSchema.safeParse({ ...valid, code: 'has space' }).success).toBe(false);
    expect(storeSchema.safeParse({ ...valid, code: 'A'.repeat(21) }).success).toBe(false);
    expect(storeSchema.safeParse({ ...valid, name: 'x'.repeat(121) }).success).toBe(false);
  });

  it('starts empty and active', () => {
    expect(emptyStoreValues()).toEqual({
      name: '',
      code: '',
      address: '',
      managerUid: '',
      active: true,
    });
  });
});

describe('parseStore', () => {
  it('reads a document tolerantly', () => {
    expect(parseStore('s1', {})).toMatchObject({
      id: 's1',
      name: '',
      code: '',
      managerUid: '',
      distributorId: '',
      isDefault: false,
      active: true,
    });
    expect(
      parseStore('s2', { managerUid: null, distributorId: null, isDefault: true }),
    ).toMatchObject({
      managerUid: '',
      distributorId: '',
      isDefault: true,
    });
  });

  it('stores trimmed values', () => {
    expect(
      toStoredStore({ name: ' A ', code: ' b ', address: ' c ', managerUid: 'u', active: false }),
    ).toEqual({ name: 'A', code: 'B', address: 'c', managerUid: 'u', active: false });
  });
});

describe('store lists', () => {
  const stores = [
    store('b', { name: 'Bravo' }),
    store('a', { name: 'Alpha', active: false }),
    store('c', { name: 'Charlie' }),
  ];

  it('sorts active first, then by name', () => {
    expect(sortStores(stores).map((s) => s.name)).toEqual(['Bravo', 'Charlie', 'Alpha']);
  });

  it('filters by status', () => {
    expect(filterStores(stores, 'all')).toHaveLength(3);
    expect(filterStores(stores, 'active').map((s) => s.id)).toEqual(['b', 'c']);
    expect(filterStores(stores, 'inactive').map((s) => s.id)).toEqual(['a']);
  });

  it('offers active stores plus the one already in use', () => {
    expect(selectableStores(stores).map((s) => s.id)).toEqual(['b', 'c']);
    expect(selectableStores(stores, 'a').map((s) => s.id)).toEqual(['b', 'c', 'a']);
  });

  it('finds a duplicate code or name, ignoring case and itself', () => {
    expect(findStoreConflicts({ code: 'b', name: 'new' }, stores, null).code?.id).toBe('b');
    expect(findStoreConflicts({ code: 'new', name: 'ALPHA' }, stores, null).name?.id).toBe('a');
    expect(findStoreConflicts({ code: 'B', name: 'Bravo' }, stores, 'b')).toEqual({
      code: null,
      name: null,
    });
  });
});

describe('deactivateBlocker', () => {
  it('blocks the default store and a store with stock', () => {
    expect(deactivateBlocker(store('a', { isDefault: true }), [])).toBe('default');
    expect(deactivateBlocker(store('a'), [0, 5])).toBe('hasStock');
    expect(deactivateBlocker(store('a'), [0, -2])).toBe('hasStock');
  });

  it('allows an empty store', () => {
    expect(deactivateBlocker(store('a'), [])).toBeNull();
    expect(deactivateBlocker(store('a'), [0, 0])).toBeNull();
  });
});
