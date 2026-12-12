/**
 * An in-memory cache of the last result of each report or overview query, so
 * going back to a page shows what it last had at once while a fresh copy loads.
 * It lives for the browser tab and is dropped on sign-out (clearQueryCache).
 */

type Entry = { value: unknown; at: number };

const MAX_ENTRIES = 60;
const entries = new Map<string, Entry>();

export function readCache<T>(key: string): { value: T; at: number } | undefined {
  const entry = entries.get(key);
  return entry ? { value: entry.value as T, at: entry.at } : undefined;
}

export function writeCache(key: string, value: unknown, now: number = Date.now()): void {
  entries.delete(key);
  entries.set(key, { value, at: now });
  // Oldest first: a Map iterates in insertion order.
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next();
    if (oldest.done) break;
    entries.delete(oldest.value);
  }
}

/** Drops every entry, or those whose key starts with `prefix`. */
export function clearQueryCache(prefix = ''): void {
  for (const key of [...entries.keys()]) {
    if (key.startsWith(prefix)) entries.delete(key);
  }
}
