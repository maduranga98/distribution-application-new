import { useCallback } from 'react';
import { collection, doc, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { isRecord, readInt, readText } from '../lib/readers';
import { parsePayment, type Payment } from '../lib/payments';
import { scopeKey, type Scope } from '../lib/scope';
import { scopedQuery } from './scopedQuery';
import { useLiveDoc, useLiveQuery, type LiveDoc, type LiveList } from './useLive';

/** Most payments read for the list and the cheques register, newest first. */
export const PAYMENTS_LIMIT = 500;

const parse = (id: string, data: unknown): Payment => parsePayment(id, data);

/**
 * Payments, newest first. A distributor's query is filtered to its own id (the
 * rules refuse any other). Needs the composite index on payments
 * (distributorId, createdAt desc) in firestore.indexes.json.
 */
export function usePayments(companyId: string | null, scope: Scope | null): LiveList<Payment> {
  const createQuery = useCallback(
    () =>
      query(
        scopedQuery(
          collection(db, 'companies', companyId ?? '', 'payments'),
          scope ?? { kind: 'distributor', distributorId: '' },
        ),
        orderBy('createdAt', 'desc'),
        limit(PAYMENTS_LIMIT),
      ),
    [companyId, scope],
  );
  return useLiveQuery(
    companyId && scope ? `payments/${companyId}/${scopeKey(scope)}` : null,
    createQuery,
    parse,
  );
}

/**
 * Cheques only, newest first. Needs the composite indexes on payments
 * (method, createdAt desc) and (distributorId, method, createdAt desc).
 */
export function useCheques(companyId: string | null, scope: Scope | null): LiveList<Payment> {
  const createQuery = useCallback(
    () =>
      query(
        scopedQuery(
          collection(db, 'companies', companyId ?? '', 'payments'),
          scope ?? { kind: 'distributor', distributorId: '' },
        ),
        where('method', '==', 'cheque'),
        orderBy('createdAt', 'desc'),
        limit(PAYMENTS_LIMIT),
      ),
    [companyId, scope],
  );
  return useLiveQuery(
    companyId && scope ? `cheques/${companyId}/${scopeKey(scope)}` : null,
    createQuery,
    parse,
  );
}

/** One payment, live, so its status follows the cheque register. */
export function usePayment(companyId: string | null, id: string | null): LiveDoc<Payment> {
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'payments', id ?? ''),
    [companyId, id],
  );
  return useLiveDoc(companyId && id ? `payment/${companyId}/${id}` : null, createRef, parse);
}

/** What a payment paid off on one invoice, as written by the payment function. */
export type PaymentShare = {
  id: string;
  invoiceId: string;
  amount: number;
  status: string;
};

function parseShare(id: string, raw: unknown): PaymentShare {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    invoiceId: readText(data, 'billId'),
    amount: readInt(data, 'amount'),
    status: readText(data, 'status'),
  };
}

/** The shares of one payment. A distributor's query also names its own distributorId. */
export function usePaymentShares(
  companyId: string | null,
  paymentId: string | null,
  distributorId: string | null,
): LiveList<PaymentShare> {
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'paymentAllocations');
    return distributorId === null
      ? query(ref, where('paymentId', '==', paymentId ?? ''))
      : query(
          ref,
          where('paymentId', '==', paymentId ?? ''),
          where('distributorId', '==', distributorId),
        );
  }, [companyId, paymentId, distributorId]);
  return useLiveQuery(
    companyId && paymentId ? `shares/${companyId}/${paymentId}/${distributorId ?? 'all'}` : null,
    createQuery,
    parseShare,
  );
}
