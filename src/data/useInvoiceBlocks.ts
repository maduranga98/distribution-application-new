import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  getCountFromServer,
  onSnapshot,
  query,
  where,
  type QueryConstraint,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  parseInvoiceBlock,
  parseRepCounter,
  parseRepDevice,
  sortBlocks,
  sortDevices,
  type InvoiceBlock,
  type RepCounter,
  type RepDevice,
} from '../lib/invoiceBlocks';
import { scopeDistributorId, scopeKey, type Scope } from '../lib/scope';
import { scopedQuery } from './scopedQuery';
import { useLiveQuery, type LiveList } from './useLive';

const parseCounter = (id: string, data: unknown): RepCounter => parseRepCounter(id, data);
const parseBlock = (id: string, data: unknown): InvoiceBlock => parseInvoiceBlock(id, data);

/** Live invoice number counters, one per rep that has reserved a block. */
export function useRepCounters(companyId: string, scope: Scope | null): LiveList<RepCounter> {
  const key = scope ? `repCounters/${companyId}/${scopeKey(scope)}` : null;
  const createQuery = useCallback(
    () =>
      scopedQuery(
        collection(db, 'companies', companyId, 'repCounters'),
        scope ?? { kind: 'distributor', distributorId: '' },
      ),
    [companyId, scope],
  );
  return useLiveQuery<RepCounter>(key, createQuery, parseCounter);
}

/** Live blocks of one rep, newest first. */
export function useRepBlocks(
  companyId: string,
  scope: Scope | null,
  repId: string | null,
): LiveList<InvoiceBlock> {
  const key = scope && repId ? `blocks/${companyId}/${scopeKey(scope)}/${repId}` : null;
  const createQuery = useCallback(
    () =>
      scopedQuery(
        collection(db, 'companies', companyId, 'repCounters', repId ?? '-', 'blocks'),
        scope ?? { kind: 'distributor', distributorId: '' },
      ),
    [companyId, scope, repId],
  );
  const live = useLiveQuery<InvoiceBlock>(key, createQuery, parseBlock);
  return useMemo<LiveList<InvoiceBlock>>(
    () => (live.status === 'ready' ? { status: 'ready', rows: sortBlocks(live.rows) } : live),
    [live],
  );
}

/** Live blocks of every given rep, merged. One listener per rep. */
export function useBlocksOfReps(
  companyId: string,
  scope: Scope | null,
  repIds: readonly string[],
): LiveList<InvoiceBlock> {
  const repKey = repIds.join(',');
  const key = scope ? `allBlocks/${companyId}/${scopeKey(scope)}/${repKey}` : null;
  const [stored, setStored] = useState<{ key: string; result: LiveList<InvoiceBlock> } | null>(
    null,
  );

  useEffect(() => {
    if (!scope || key === null || repKey === '') return;
    const ids = repKey.split(',');
    const perRep = new Map<string, InvoiceBlock[]>();
    const publish = () =>
      setStored({
        key,
        result: { status: 'ready', rows: [...perRep.values()].flat() },
      });
    const unsubscribes = ids.map((repId) =>
      onSnapshot(
        scopedQuery(collection(db, 'companies', companyId, 'repCounters', repId, 'blocks'), scope),
        (snapshot) => {
          perRep.set(
            repId,
            snapshot.docs.map((item) => parseBlock(item.id, item.data())),
          );
          if (perRep.size === ids.length) publish();
        },
        (error) => setStored({ key, result: { status: 'error', message: error.message } }),
      ),
    );
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }, [companyId, scope, key, repKey]);

  if (key !== null && repKey === '') return { status: 'ready', rows: [] };
  if (key === null || stored?.key !== key) return { status: 'loading' };
  return stored.result;
}

/** Live devices of every given rep, merged and newest activity first. One listener per rep. */
export function useDevicesOfReps(
  companyId: string,
  scope: Scope | null,
  repIds: readonly string[],
): LiveList<RepDevice> {
  const repKey = repIds.join(',');
  const key = scope ? `devices/${companyId}/${scopeKey(scope)}/${repKey}` : null;
  const [stored, setStored] = useState<{ key: string; result: LiveList<RepDevice> } | null>(null);

  useEffect(() => {
    if (!scope || key === null || repKey === '') return;
    const ids = repKey.split(',');
    const perRep = new Map<string, RepDevice[]>();
    const unsubscribes = ids.map((repId) =>
      onSnapshot(
        scopedQuery(collection(db, 'companies', companyId, 'repCounters', repId, 'devices'), scope),
        (snapshot) => {
          perRep.set(
            repId,
            snapshot.docs.map((item) => {
              const device = parseRepDevice(item.id, item.data());
              return device.repId === '' ? { ...device, repId } : device;
            }),
          );
          if (perRep.size === ids.length) {
            setStored({
              key,
              result: { status: 'ready', rows: sortDevices([...perRep.values()].flat()) },
            });
          }
        },
        (error) => setStored({ key, result: { status: 'error', message: error.message } }),
      ),
    );
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }, [companyId, scope, key, repKey]);

  if (key !== null && repKey === '') return { status: 'ready', rows: [] };
  if (key === null || stored?.key !== key) return { status: 'loading' };
  return stored.result;
}

/** What to count: a rep's invoices, optionally only those numbered within a range. */
export type InvoiceCountSpec = { key: string; repId: string; start?: number; end?: number };

export type InvoiceCountsState =
  | { status: 'loading' }
  | { status: 'ready'; counts: ReadonlyMap<string, number> }
  | { status: 'error' };

/** Field on an invoice that holds the sequence number (123 in INV-ABC-000123). */
const SEQUENCE_FIELD = 'invoiceSeq';

/**
 * Counts invoices on the server for each spec, with the distributor filter added
 * for a distributor-scoped user. `version` makes it count again (after a void).
 */
export function useInvoiceCounts(
  companyId: string,
  scope: Scope | null,
  specs: readonly InvoiceCountSpec[],
  version = 0,
): InvoiceCountsState {
  const specKey = specs
    .map((spec) => `${spec.key}:${spec.repId}:${spec.start ?? ''}:${spec.end ?? ''}`)
    .join('|');
  const key = scope ? `${companyId}/${scopeKey(scope)}/${specKey}/${version}` : null;
  const [stored, setStored] = useState<{ key: string; result: InvoiceCountsState } | null>(null);

  useEffect(() => {
    if (!scope || key === null) return;
    let cancelled = false;
    const distributorId = scopeDistributorId(scope);
    const invoices = collection(db, 'companies', companyId, 'invoices');

    Promise.all(
      specs.map(async (spec) => {
        const constraints: QueryConstraint[] = [];
        if (distributorId !== null) constraints.push(where('distributorId', '==', distributorId));
        constraints.push(where('repId', '==', spec.repId));
        if (spec.start !== undefined) constraints.push(where(SEQUENCE_FIELD, '>=', spec.start));
        if (spec.end !== undefined) constraints.push(where(SEQUENCE_FIELD, '<=', spec.end));
        const snapshot = await getCountFromServer(query(invoices, ...constraints));
        return [spec.key, snapshot.data().count] as const;
      }),
    ).then(
      (entries) => {
        if (!cancelled) {
          setStored({ key, result: { status: 'ready', counts: new Map(entries) } });
        }
      },
      () => {
        if (!cancelled) setStored({ key, result: { status: 'error' } });
      },
    );
    return () => {
      cancelled = true;
    };
    // `specs` is summarised by specKey, which is part of `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, scope, key]);

  if (key === null || stored?.key !== key) return { status: 'loading' };
  return stored.result;
}
