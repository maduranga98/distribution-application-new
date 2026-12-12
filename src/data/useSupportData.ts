import { useCallback, useEffect, useState } from 'react';
import type { SupportCollection, SupportDoc } from '../lib/platform';
import { supportReadCollection, supportReadCompany, type SupportCompany } from './platformApi';
import { useLoad, type Loaded } from './useLoad';

/** A company's profile, settings and counts for support mode. Opening it is audited. */
export function useSupportCompany(companyId: string | null): {
  state: Loaded<SupportCompany>;
  reload: () => void;
} {
  const load = useCallback(() => supportReadCompany(companyId ?? ''), [companyId]);
  return useLoad(companyId, load);
}

type Stored = {
  key: string;
  docs: SupportDoc[];
  next: string | null;
  error: string | null;
  loadingMore: boolean;
};

export type SupportCollectionState = {
  status: 'loading' | 'ready' | 'error';
  docs: SupportDoc[];
  message: string;
  hasMore: boolean;
  loadingMore: boolean;
  loadMore: () => void;
  reload: () => void;
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** One company collection in support mode, a page at a time. */
export function useSupportCollection(
  companyId: string,
  collection: SupportCollection,
): SupportCollectionState {
  const [version, setVersion] = useState(0);
  const [stored, setStored] = useState<Stored | null>(null);
  const key = `${companyId}/${collection}/${version}`;

  useEffect(() => {
    let cancelled = false;
    supportReadCollection(companyId, collection, null).then(
      (page) => {
        if (!cancelled) {
          setStored({ key, docs: page.docs, next: page.next, error: null, loadingMore: false });
        }
      },
      (error: unknown) => {
        if (!cancelled) {
          setStored({ key, docs: [], next: null, error: messageOf(error), loadingMore: false });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [companyId, collection, key]);

  const current = stored?.key === key ? stored : null;
  const next = current?.next ?? null;

  const loadMore = useCallback(() => {
    if (next === null) return;
    setStored((previous) =>
      previous?.key === key ? { ...previous, loadingMore: true } : previous,
    );
    supportReadCollection(companyId, collection, next).then(
      (page) =>
        setStored((previous) =>
          previous?.key === key
            ? {
                ...previous,
                docs: [...previous.docs, ...page.docs],
                next: page.next,
                loadingMore: false,
              }
            : previous,
        ),
      (error: unknown) =>
        setStored((previous) =>
          previous?.key === key
            ? { ...previous, error: messageOf(error), loadingMore: false }
            : previous,
        ),
    );
  }, [companyId, collection, key, next]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);

  return {
    status: !current ? 'loading' : current.error && current.docs.length === 0 ? 'error' : 'ready',
    docs: current?.docs ?? [],
    message: current?.error ?? '',
    hasMore: next !== null,
    loadingMore: current?.loadingMore ?? false,
    loadMore,
    reload,
  };
}
