/**
 * Report filters kept in localStorage: the ones last used, and any the user
 * named and saved. Everything read back is checked, because storage can hold
 * anything (old versions, edits, another tab).
 */

export type Filters = Record<string, string>;
export type SavedFilter = { name: string; filters: Filters };
export type FilterStore = { last: Filters | null; saved: SavedFilter[] };

/** The most filters one report keeps. */
export const MAX_SAVED = 10;
export const MAX_NAME_LENGTH = 40;

export const EMPTY_STORE: FilterStore = { last: null, saved: [] };

/** The slice of Storage these functions use, so tests can pass a plain object. */
export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function storageKey(companyId: string, reportId: string): string {
  return `reports.filters.v1.${companyId}.${reportId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The text fields of `value` that `defaults` names; missing ones take the default. */
export function cleanFilters(value: unknown, defaults: Filters): Filters {
  const source = isRecord(value) ? value : {};
  const out: Filters = {};
  for (const [key, fallback] of Object.entries(defaults)) {
    const item = source[key];
    out[key] = typeof item === 'string' ? item : fallback;
  }
  return out;
}

export function readStore(
  storage: KeyValueStorage | null,
  key: string,
  defaults: Filters,
): FilterStore {
  if (!storage) return EMPTY_STORE;
  let parsed: unknown;
  try {
    const text = storage.getItem(key);
    parsed = text === null ? null : (JSON.parse(text) as unknown);
  } catch {
    return EMPTY_STORE;
  }
  if (!isRecord(parsed)) return EMPTY_STORE;
  const saved: SavedFilter[] = [];
  if (Array.isArray(parsed.saved)) {
    for (const item of parsed.saved as unknown[]) {
      if (!isRecord(item) || typeof item.name !== 'string' || item.name.trim() === '') continue;
      saved.push({
        name: item.name.slice(0, MAX_NAME_LENGTH),
        filters: cleanFilters(item.filters, defaults),
      });
    }
  }
  return {
    last: isRecord(parsed.last) ? cleanFilters(parsed.last, defaults) : null,
    saved: saved.slice(0, MAX_SAVED),
  };
}

/** Writes the store; a full or blocked storage is not an error worth stopping a report for. */
export function writeStore(
  storage: KeyValueStorage | null,
  key: string,
  store: FilterStore,
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

export function rememberLast(store: FilterStore, filters: Filters): FilterStore {
  return { ...store, last: filters };
}

/** Adds or replaces a named filter. Returns the store unchanged when the name is blank. */
export function saveFilter(store: FilterStore, name: string, filters: Filters): FilterStore {
  const trimmed = name.trim().slice(0, MAX_NAME_LENGTH);
  if (trimmed === '') return store;
  const others = store.saved.filter((item) => item.name.toLowerCase() !== trimmed.toLowerCase());
  return { ...store, saved: [...others, { name: trimmed, filters }].slice(-MAX_SAVED) };
}

export function removeFilter(store: FilterStore, name: string): FilterStore {
  return { ...store, saved: store.saved.filter((item) => item.name !== name) };
}

export function sameFilters(a: Filters, b: Filters): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => (a[key] ?? '') === (b[key] ?? ''));
}
