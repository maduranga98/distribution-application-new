import { useCallback, useMemo } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import {
  parseAdjustmentEntry,
  parseInvoiceEntry,
  parsePaymentEntry,
  parseReturnEntry,
  type LedgerSource,
} from '../lib/customerLedger';
import { scopeKey, type Scope } from '../lib/scope';
import { scopedQuery } from './scopedQuery';
import { useLiveQuery, type LiveList } from './useLive';

export type LedgerState =
  | { status: 'loading' }
  | { status: 'ready'; sources: LedgerSource[] }
  | { status: 'error'; message: string };

type Parser = (id: string, data: unknown) => LedgerSource | null;

const parseInvoice: Parser = parseInvoiceEntry;
const parseReturn: Parser = parseReturnEntry;
const parsePayment: Parser = parsePaymentEntry;
const parseAdjustment: Parser = parseAdjustmentEntry;

function useSource(
  companyId: string,
  scope: Scope | null,
  customerId: string | null,
  name: 'invoices' | 'returns' | 'payments' | 'balanceAdjustments',
  parse: Parser,
): LiveList<LedgerSource | null> {
  const key =
    scope && customerId ? `ledger/${companyId}/${scopeKey(scope)}/${customerId}/${name}` : null;
  // Payments name their payer as partyId (and type); everything else names a customerId.
  const createQuery = useCallback(() => {
    const base = scopedQuery(
      collection(db, 'companies', companyId, name),
      scope ?? { kind: 'distributor', distributorId: '' },
    );
    return name === 'payments'
      ? query(base, where('partyId', '==', customerId ?? ''), where('type', '==', 'customer'))
      : query(base, where('customerId', '==', customerId ?? ''));
  }, [companyId, scope, customerId, name]);
  return useLiveQuery<LedgerSource | null>(key, createQuery, parse);
}

/**
 * Live bills, returns, payments and opening-balance adjustments of one
 * customer. Every query carries the caller's distributor scope as well as the
 * customer id, which the Firestore rules require for a distributor.
 */
export function useCustomerLedger(
  companyId: string,
  scope: Scope | null,
  customerId: string | null,
): LedgerState {
  const invoices = useSource(companyId, scope, customerId, 'invoices', parseInvoice);
  const returns = useSource(companyId, scope, customerId, 'returns', parseReturn);
  const payments = useSource(companyId, scope, customerId, 'payments', parsePayment);
  const adjustments = useSource(
    companyId,
    scope,
    customerId,
    'balanceAdjustments',
    parseAdjustment,
  );

  return useMemo<LedgerState>(() => {
    const all = [invoices, returns, payments, adjustments];
    const failed = all.find((item) => item.status === 'error');
    if (failed?.status === 'error') return { status: 'error', message: failed.message };
    if (all.some((item) => item.status === 'loading')) return { status: 'loading' };
    const sources: LedgerSource[] = [];
    for (const item of all) {
      if (item.status !== 'ready') continue;
      for (const row of item.rows) if (row) sources.push(row);
    }
    return { status: 'ready', sources };
  }, [invoices, returns, payments, adjustments]);
}
