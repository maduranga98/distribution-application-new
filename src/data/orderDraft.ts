import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addDraftLine,
  draftKey,
  emptyDraft,
  isDraftEmpty,
  parseDraft,
  removeDraftLine,
  serializeDraft,
  setDraftQty,
  type OrderDraft,
} from '../lib/orders';

/**
 * The order draft lives in this browser's localStorage, one per user and
 * distributor, so an order can be built with no connection and survives a
 * reload. Only a submit (placeOrder) needs the network. Storage can be
 * unavailable (private mode, full): the draft then lives in memory only.
 */

function readStored(key: string): OrderDraft | null {
  try {
    return parseDraft(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

function writeStored(key: string, draft: OrderDraft): void {
  try {
    if (isDraftEmpty(draft)) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, serializeDraft(draft));
  } catch {
    // Storage is unavailable; the draft stays in memory.
  }
}

function removeStored(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing to remove.
  }
}

/** A fresh id for one submit. */
export function newClientRef(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

export type DraftApi = {
  draft: OrderDraft;
  /** Whether the draft was restored from an earlier visit. */
  restored: boolean;
  addLine: (productId: string) => void;
  setQty: (productId: string, qty: number) => void;
  removeLine: (productId: string) => void;
  setNotes: (notes: string) => void;
  /** Empties the draft and forgets it, and starts a new submit reference. */
  discard: () => void;
  /** Forgets the stored draft after a successful submit. */
  clear: () => void;
};

/** Mount with `key={distributorId}`, so changing the distributor starts that distributor's draft. */
export function useOrderDraft(companyId: string, uid: string, distributorId: string): DraftApi {
  const key = useMemo(
    () => draftKey(companyId, uid, distributorId),
    [companyId, uid, distributorId],
  );
  const [initial] = useState(() => readStored(key));
  const [draft, setDraft] = useState<OrderDraft>(
    () => initial ?? emptyDraft(distributorId, newClientRef(), Date.now()),
  );

  // Save shortly after the last change, so typing does not write on every key.
  useEffect(() => {
    const timer = window.setTimeout(() => writeStored(key, draft), 300);
    return () => window.clearTimeout(timer);
  }, [key, draft]);

  const addLine = useCallback(
    (productId: string) => setDraft((current) => addDraftLine(current, productId, Date.now())),
    [],
  );
  const setQty = useCallback(
    (productId: string, qty: number) =>
      setDraft((current) => setDraftQty(current, productId, qty, Date.now())),
    [],
  );
  const removeLine = useCallback(
    (productId: string) => setDraft((current) => removeDraftLine(current, productId, Date.now())),
    [],
  );
  const setNotes = useCallback(
    (notes: string) => setDraft((current) => ({ ...current, notes, savedAt: Date.now() })),
    [],
  );
  const discard = useCallback(() => {
    removeStored(key);
    setDraft(emptyDraft(distributorId, newClientRef(), Date.now()));
  }, [key, distributorId]);
  const clear = useCallback(() => removeStored(key), [key]);

  return {
    draft,
    restored: initial !== null && !isDraftEmpty(initial),
    addLine,
    setQty,
    removeLine,
    setNotes,
    discard,
    clear,
  };
}
