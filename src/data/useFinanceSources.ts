import { useCallback } from 'react';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  where,
  type CollectionReference,
  type DocumentData,
  type Query,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  parseAdjustmentSource,
  parseInvoiceSource,
  type AdjustmentSource,
  type InvoiceSource,
  type PartyType,
} from '../lib/financeSources';
import { parsePayment, type Payment } from '../lib/payments';
import { scopeDistributorId, scopeKey, type Scope } from '../lib/scope';
import { scopedQuery } from './scopedQuery';
import { useLoad, type Loaded } from './useLoad';

/** Most documents read of each kind; the newest are kept and `truncated` says when there were more. */
export const SOURCES_LIMIT = 5000;

export type FinanceSources = {
  invoices: InvoiceSource[];
  payments: Payment[];
  adjustments: AdjustmentSource[];
  /** True when a kind hit the limit, so the oldest history is missing. */
  truncated: boolean;
};

async function readAll<T>(
  source: Query<DocumentData>,
  parse: (id: string, data: DocumentData) => T | null,
): Promise<{ rows: T[]; truncated: boolean }> {
  const snapshot = await getDocs(query(source, limit(SOURCES_LIMIT)));
  const rows: T[] = [];
  for (const item of snapshot.docs) {
    const row = parse(item.id, item.data());
    if (row !== null) rows.push(row);
  }
  return { rows, truncated: snapshot.size >= SOURCES_LIMIT };
}

async function loadSources(
  queries: {
    invoices: Query<DocumentData>;
    payments: Query<DocumentData>;
    adjustments: Query<DocumentData>;
  },
): Promise<FinanceSources> {
  const [invoices, payments, adjustments] = await Promise.all([
    readAll(queries.invoices, parseInvoiceSource),
    readAll(queries.payments, (id, data) => parsePayment(id, data)),
    readAll(queries.adjustments, parseAdjustmentSource),
  ]);
  return {
    invoices: invoices.rows,
    payments: payments.rows,
    adjustments: adjustments.rows,
    truncated: invoices.truncated || payments.truncated || adjustments.truncated,
  };
}

/**
 * Everything that moves any balance in the caller's scope, read once (and
 * again on `reload`): for the Balances page. Needs composite indexes
 * (distributorId, createdAt desc) on invoices, payments and balanceAdjustments.
 */
export function useBalanceSources(
  companyId: string | null,
  scope: Scope | null,
): { state: Loaded<FinanceSources>; reload: () => void } {
  const load = useCallback(() => {
    const own = scope ?? { kind: 'distributor' as const, distributorId: '' };
    const newest = (name: string) =>
      query(
        scopedQuery(collection(db, 'companies', companyId ?? '', name), own),
        orderBy('createdAt', 'desc'),
      );
    return loadSources({
      invoices: newest('invoices'),
      payments: newest('payments'),
      adjustments: newest('balanceAdjustments'),
    });
  }, [companyId, scope]);
  return useLoad(companyId && scope ? `balances/${companyId}/${scopeKey(scope)}` : null, load);
}

function whereParty(
  base: CollectionReference<DocumentData>,
  scope: Scope,
  field: string,
  partyId: string,
): Query<DocumentData> {
  // A distributor's own id is already in the scope filter; repeating it would add a second equality.
  if (field === 'distributorId' && scopeDistributorId(scope) !== null) return scopedQuery(base, scope);
  return query(scopedQuery(base, scope), where(field, '==', partyId));
}

/**
 * Everything that moves one party's balance, read once: for its statement.
 * A customer's invoices and returns are those naming it; a distributor's bills
 * are its distributor_sale invoices. Distributor scope is added for the rules.
 */
export function usePartySources(
  companyId: string | null,
  scope: Scope | null,
  partyType: PartyType,
  partyId: string | null,
): { state: Loaded<FinanceSources>; reload: () => void } {
  const load = useCallback(() => {
    const own = scope ?? { kind: 'distributor' as const, distributorId: '' };
    const id = partyId ?? '';
    const company = (name: string) => collection(db, 'companies', companyId ?? '', name);
    const invoices =
      partyType === 'customer'
        ? whereParty(company('invoices'), own, 'customerId', id)
        : query(
            whereParty(company('invoices'), own, 'distributorId', id),
            where('type', '==', 'distributor_sale'),
          );
    const payments = query(
      whereParty(company('payments'), own, 'partyId', id),
      where('type', '==', partyType),
    );
    const adjustments = whereParty(
      company('balanceAdjustments'),
      own,
      partyType === 'customer' ? 'customerId' : 'partyId',
      id,
    );
    return loadSources({ invoices, payments, adjustments });
  }, [companyId, scope, partyType, partyId]);
  return useLoad(
    companyId && scope && partyId
      ? `party/${companyId}/${scopeKey(scope)}/${partyType}/${partyId}`
      : null,
    load,
  );
}
