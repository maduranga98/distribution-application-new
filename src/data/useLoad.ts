import { useCallback, useEffect, useState } from 'react';

export type Loaded<T> =
  | { status: 'loading' }
  | { status: 'ready'; value: T }
  | { status: 'error'; message: string };

type Stored<T> = { key: string; version: number; result: Loaded<T> };

/**
 * Loads something once per `key` (null while it cannot load yet) and again
 * when `reload` is called. `load` must be stable (useCallback). For reads that
 * are too big to keep live, such as a company's whole payment history.
 */
export function useLoad<T>(
  key: string | null,
  load: () => Promise<T>,
): { state: Loaded<T>; reload: () => void } {
  const [version, setVersion] = useState(0);
  const [stored, setStored] = useState<Stored<T> | null>(null);

  useEffect(() => {
    if (key === null) return;
    let cancelled = false;
    load().then(
      (value) => {
        if (!cancelled) setStored({ key, version, result: { status: 'ready', value } });
      },
      (error: unknown) => {
        if (!cancelled) {
          const message = error instanceof Error ? error.message : String(error);
          setStored({ key, version, result: { status: 'error', message } });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key, version, load]);

  const reload = useCallback(() => setVersion((current) => current + 1), []);
  const state: Loaded<T> =
    key === null || stored?.key !== key || stored.version !== version
      ? { status: 'loading' }
      : stored.result;
  return { state, reload };
}
