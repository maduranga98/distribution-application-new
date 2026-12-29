import { useCallback, useMemo } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { isRecord, readText } from '../lib/readers';
import { scopeKey, type Scope } from '../lib/scope';
import { parsePlanCustomer, type PlanCustomer, type ShopContact } from '../lib/visits';
import { scopedQuery } from './scopedQuery';
import { useLiveQuery, type LiveList } from './useLive';
import { useLoad, type Loaded } from './useLoad';

const IN_LIMIT = 30;

function contact(kind: ShopContact['kind'], customerKey: string) {
  return (_id: string, raw: unknown): ShopContact => {
    const source = isRecord(raw) ? raw : {};
    return {
      repId: readText(source, 'repId'),
      customerId: readText(source, customerKey),
      kind,
    };
  };
}

const parseBill = contact('billed', 'customerId');
const parsePayment = contact('collected', 'partyId');
const parseVisit = contact('noSale', 'customerId');

function useDayContacts(
  name: string,
  companyId: string,
  scope: Scope | null,
  date: string,
  parse: (id: string, data: unknown) => ShopContact,
): LiveList<ShopContact> {
  const createQuery = useCallback(
    () =>
      query(
        scopedQuery(
          collection(db, 'companies', companyId, name),
          scope ?? { kind: 'distributor', distributorId: '' },
        ),
        where('date', '==', date),
      ),
    [name, companyId, scope, date],
  );
  const key = scope && date ? `${name}/${companyId}/${scopeKey(scope)}/${date}` : null;
  return useLiveQuery(key, createQuery, parse);
}

/** Everything reps did at shops on one day, live. */
export function useShopContacts(
  companyId: string,
  scope: Scope | null,
  date: string,
): LiveList<ShopContact> {
  const bills = useDayContacts('invoices', companyId, scope, date, parseBill);
  const payments = useDayContacts('payments', companyId, scope, date, parsePayment);
  const visits = useDayContacts('visits', companyId, scope, date, parseVisit);
  return useMemo<LiveList<ShopContact>>(() => {
    const lists = [bills, payments, visits];
    const failed = lists.find((list) => list.status === 'error');
    if (failed) return failed;
    if (lists.some((list) => list.status === 'loading')) return { status: 'loading' };
    return {
      status: 'ready',
      rows: lists.flatMap((list) => (list.status === 'ready' ? list.rows : [])),
    };
  }, [bills, payments, visits]);
}

/** The shops on the given routes. */
export function usePlanCustomers(
  companyId: string,
  scope: Scope | null,
  routeIds: readonly string[],
): Loaded<PlanCustomer[]> {
  const ids = [...routeIds].sort().join(',');
  const load = useCallback(async () => {
    if (ids === '' || !scope) return [];
    const wanted = ids.split(',');
    const chunks: string[][] = [];
    for (let start = 0; start < wanted.length; start += IN_LIMIT) {
      chunks.push(wanted.slice(start, start + IN_LIMIT));
    }
    const snapshots = await Promise.all(
      chunks.map((chunk) =>
        getDocs(
          query(
            scopedQuery(collection(db, 'companies', companyId, 'customers'), scope),
            where('routeId', 'in', chunk),
          ),
        ),
      ),
    );
    return snapshots.flatMap((snapshot) =>
      snapshot.docs.map((item) => parsePlanCustomer(item.id, item.data())),
    );
  }, [companyId, scope, ids]);
  const key = scope ? `planCustomers/${companyId}/${scopeKey(scope)}/${ids}` : null;
  return useLoad(key, load).state;
}
