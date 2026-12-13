import { useCallback } from 'react';
import { collection, doc, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { parseDeposit, type ChequeDeposit } from '../lib/cheques';
import { parsePayment, type Payment } from '../lib/payments';
import { scopeKey, type Scope } from '../lib/scope';
import { scopedQuery } from './scopedQuery';
import { useLiveDoc, useLiveQuery, type LiveDoc, type LiveList } from './useLive';

/** Most slips listed on the Deposits tab, newest first. */
export const DEPOSITS_LIMIT = 200;

const parse = (id: string, data: unknown): ChequeDeposit => parseDeposit(id, data);
const parseCheque = (id: string, data: unknown): Payment => parsePayment(id, data);

/** The deposit slips in scope, newest first. Needs the index on chequeDeposits (distributorId, createdAt desc). */
export function useChequeDeposits(
  companyId: string | null,
  scope: Scope | null,
): LiveList<ChequeDeposit> {
  const createQuery = useCallback(
    () =>
      query(
        scopedQuery(
          collection(db, 'companies', companyId ?? '', 'chequeDeposits'),
          scope ?? { kind: 'distributor', distributorId: '' },
        ),
        orderBy('createdAt', 'desc'),
        limit(DEPOSITS_LIMIT),
      ),
    [companyId, scope],
  );
  return useLiveQuery(
    companyId && scope ? `chequeDeposits/${companyId}/${scopeKey(scope)}` : null,
    createQuery,
    parse,
  );
}

/** One slip, live. */
export function useChequeDeposit(
  companyId: string | null,
  id: string | null,
): LiveDoc<ChequeDeposit> {
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'chequeDeposits', id ?? ''),
    [companyId, id],
  );
  return useLiveDoc(companyId && id ? `chequeDeposit/${companyId}/${id}` : null, createRef, parse);
}

/** The cheques banked on one slip (payments whose chequeDepositId is the slip). */
export function useDepositCheques(
  companyId: string | null,
  scope: Scope | null,
  depositId: string | null,
): LiveList<Payment> {
  const createQuery = useCallback(
    () =>
      query(
        scopedQuery(
          collection(db, 'companies', companyId ?? '', 'payments'),
          scope ?? { kind: 'distributor', distributorId: '' },
        ),
        where('chequeDepositId', '==', depositId ?? ''),
      ),
    [companyId, scope, depositId],
  );
  return useLiveQuery(
    companyId && scope && depositId
      ? `depositCheques/${companyId}/${scopeKey(scope)}/${depositId}`
      : null,
    createQuery,
    parseCheque,
  );
}
