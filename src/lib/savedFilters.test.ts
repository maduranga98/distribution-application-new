import { describe, expect, it } from 'vitest';
import {
  EMPTY_STORE,
  MAX_SAVED,
  cleanFilters,
  readStore,
  rememberLast,
  removeFilter,
  sameFilters,
  saveFilter,
  storageKey,
  writeStore,
  type KeyValueStorage,
} from './savedFilters';

const DEFAULTS = { distributorId: '', view: 'all' };

function memory(
  initial: Record<string, string> = {},
): KeyValueStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe('readStore', () => {
  it('returns an empty store without storage, data or valid JSON', () => {
    expect(readStore(null, 'k', DEFAULTS)).toEqual(EMPTY_STORE);
    expect(readStore(memory(), 'k', DEFAULTS)).toEqual(EMPTY_STORE);
    expect(readStore(memory({ k: '{nope' }), 'k', DEFAULTS)).toEqual(EMPTY_STORE);
    expect(readStore(memory({ k: '[1]' }), 'k', DEFAULTS)).toEqual(EMPTY_STORE);
  });

  it('keeps only the known text fields and fills the rest from the defaults', () => {
    const storage = memory({
      k: JSON.stringify({
        last: { distributorId: 'd1', view: 7, extra: 'x' },
        saved: [{ name: 'Colombo', filters: { distributorId: 'd2' } }, { name: '  ' }, 'junk'],
      }),
    });
    expect(readStore(storage, 'k', DEFAULTS)).toEqual({
      last: { distributorId: 'd1', view: 'all' },
      saved: [{ name: 'Colombo', filters: { distributorId: 'd2', view: 'all' } }],
    });
  });

  it('survives a storage that throws', () => {
    const broken: KeyValueStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(readStore(broken, 'k', DEFAULTS)).toEqual(EMPTY_STORE);
    expect(writeStore(broken, 'k', EMPTY_STORE)).toBe(false);
  });
});

describe('saving', () => {
  it('writes and reads back', () => {
    const storage = memory();
    const key = storageKey('co1', 'sales');
    const store = rememberLast(
      saveFilter(EMPTY_STORE, 'Colombo', { distributorId: 'd1', view: 'all' }),
      {
        distributorId: 'd2',
        view: 'all',
      },
    );
    expect(writeStore(storage, key, store)).toBe(true);
    expect(readStore(storage, key, DEFAULTS)).toEqual(store);
    expect(key).toBe('reports.filters.v1.co1.sales');
  });

  it('replaces a filter of the same name, ignoring case, and refuses a blank name', () => {
    let store = saveFilter(EMPTY_STORE, 'Weekly', { distributorId: 'd1', view: 'all' });
    store = saveFilter(store, 'weekly', { distributorId: 'd2', view: 'all' });
    expect(store.saved).toEqual([
      { name: 'weekly', filters: { distributorId: 'd2', view: 'all' } },
    ]);
    expect(saveFilter(store, '   ', DEFAULTS)).toBe(store);
  });

  it('keeps the newest ten and removes by name', () => {
    let store = EMPTY_STORE;
    for (let i = 0; i < MAX_SAVED + 3; i += 1) store = saveFilter(store, `f${i}`, DEFAULTS);
    expect(store.saved).toHaveLength(MAX_SAVED);
    expect(store.saved[0]?.name).toBe('f3');
    expect(removeFilter(store, 'f3').saved).toHaveLength(MAX_SAVED - 1);
  });

  it('compares and cleans filters', () => {
    expect(sameFilters({ a: '1' }, { a: '1', b: '' })).toBe(true);
    expect(sameFilters({ a: '1' }, { a: '2' })).toBe(false);
    expect(cleanFilters(null, DEFAULTS)).toEqual(DEFAULTS);
  });
});
