import { useCallback, useEffect, useState } from 'react';
import type { Loaded } from './useLoad';
import { readCache, writeCache } from './queryCache';

type Stored<T> = { key: string; version: number; result: Loaded<T>; at: number };

export type CachedLoad<T> = {
  state: Loaded<T>;
  /** A copy older than `ttlMs` is on screen while a fresh one loads. */
  refreshing: boolean;
  /** When the value on screen was loaded (ms since epoch), or null while loading. */
  updatedAt: number | null;
  /** Loads again now, whatever the age of the cached copy. */
  reload: () => void;
};

/**
 * Loads something once per `key` and remembers the result (see queryCache). A
 * copy younger than `ttlMs` is used as it is; an older one is shown at once
 * and replaced when the fresh load arrives. `load` must be stable (useCallback).
 * `key` is null while the load cannot run yet.
 */
export function useCachedLoad<T>(
  key: string | null,
  load: () => Promise<T>,
  ttlMs = 60_000,
): CachedLoad<T> {
  const [version, setVersion] = useState(0);
  const [stored, setStored] = useState<Stored<T> | null>(null);
  // Only labels a cached copy as fresh or refreshing; the effect below decides whether to load.
  const [mountedAt] = useState(() => Date.now());

  useEffect(() => {
    if (key === null) return;
    const hit = readCache<T>(key);
    if (version === 0 && hit && Date.now() - hit.at < ttlMs) return;
    let cancelled = false;
    load().then(
      (value) => {
        const at = Date.now();
        writeCache(key, value, at);
        if (!cancelled) setStored({ key, version, result: { status: 'ready', value }, at });
      },
      (error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : String(error);
        setStored({ key, version, result: { status: 'error', message }, at: Date.now() });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key, version, load, ttlMs]);

  const reload = useCallback(() => setVersion((current) => current + 1), []);

  if (key === null)
    return { state: { status: 'loading' }, refreshing: false, updatedAt: null, reload };
  if (stored?.key === key && stored.version === version) {
    return { state: stored.result, refreshing: false, updatedAt: stored.at, reload };
  }
  const hit = readCache<T>(key);
  if (hit) {
    const fresh = version === 0 && mountedAt - hit.at < ttlMs;
    return {
      state: { status: 'ready', value: hit.value },
      refreshing: !fresh,
      updatedAt: hit.at,
      reload,
    };
  }
  return { state: { status: 'loading' }, refreshing: false, updatedAt: null, reload };
}
