import { useCallback } from 'react';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '../firebase';
import { parseBill, type Bill } from '../lib/bills';
import {
  parseCompanyAccount,
  parseCompanyEntry,
  type CompanyAccount,
  type CompanyEntry,
  type Receipt,
} from '../lib/companyAccounts';
import type { DistributorCredit } from '../lib/companyReport';
import { toColomboDate } from '../lib/dates';
import { parseAdjustmentSource } from '../lib/financeSources';
import { parsePayment, paymentDate } from '../lib/payments';
import { useLiveQuery, type LiveList } from './useLive';
import { useLoad, type Loaded } from './useLoad';

const parseAccountDoc = (id: string, data: DocumentData): CompanyAccount =>
  parseCompanyAccount(id, data);
const parseEntryDoc = (id: string, data: DocumentData): CompanyEntry => parseCompanyEntry(id, data);

export function useCompanyAccountList(companyId: string | null): LiveList<CompanyAccount> {
  const createQuery = useCallback(
    () => query(collection(db, 'companies', companyId ?? '', 'companyAccounts')),
    [companyId],
  );
  return useLiveQuery(companyId ? `${companyId}/companyAccounts` : null, createQuery, parseAccountDoc);
}

/** The whole book, newest first, live: balances need every entry since the accounts opened. */
export function useCompanyEntries(companyId: string | null): LiveList<CompanyEntry> {
  const createQuery = useCallback(
    () => query(collection(db, 'companies', companyId ?? '', 'companyEntries'), orderBy('date', 'desc')),
    [companyId],
  );
  return useLiveQuery(companyId ? `${companyId}/companyEntries` : null, createQuery, parseEntryDoc);
}

const PAGE = 2000;

/** Every document of a query, page by page: a total worked out from part of them would be wrong. */
async function readEvery(source: Query<DocumentData>): Promise<QueryDocumentSnapshot[]> {
  const docs: QueryDocumentSnapshot[] = [];
  let last: QueryDocumentSnapshot | undefined;
  for (;;) {
    const page = await getDocs(
      last ? query(source, startAfter(last), limit(PAGE)) : query(source, limit(PAGE)),
    );
    docs.push(...page.docs);
    if (page.size < PAGE) return docs;
    last = page.docs[page.docs.length - 1];
  }
}

export type DistributorMoney = {
  bills: Bill[];
  receipts: Receipt[];
  credits: DistributorCredit[];
};

/** Company bills, distributor payments and credits: the figures the other screens already record. */
export function useDistributorMoney(companyId: string): {
  state: Loaded<DistributorMoney>;
  reload: () => void;
} {
  const load = useCallback(async (): Promise<DistributorMoney> => {
    const company = (name: string) => collection(db, 'companies', companyId, name);
    const [bills, payments, adjustments] = await Promise.all([
      readEvery(query(company('invoices'), where('type', '==', 'distributor_sale'))),
      readEvery(query(company('payments'), where('type', '==', 'distributor'))),
      readEvery(query(company('balanceAdjustments'), where('partyType', '==', 'distributor'))),
    ]);
    return {
      bills: bills.map((item) => parseBill(item.id, item.data())),
      receipts: payments.map((item) => {
        const payment = parsePayment(item.id, item.data());
        return {
          distributorId: payment.distributorId || payment.partyId,
          amount: payment.amount,
          method: payment.method,
          status: payment.status,
          date: paymentDate(payment),
          bankedDate: payment.bankedAt ? toColomboDate(payment.bankedAt) : '',
        };
      }),
      credits: adjustments.flatMap((item) => {
        const source = parseAdjustmentSource(item.id, item.data());
        if (!source || (source.type !== 'credit_note' && source.type !== 'write_off')) return [];
        return [
          {
            distributorId: source.partyId,
            type: source.type,
            amount: -source.amount,
            date: source.date,
          },
        ];
      }),
    };
  }, [companyId]);
  return useLoad(`companyMoney/${companyId}`, load);
}
