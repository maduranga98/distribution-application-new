import {
  collection,
  endAt,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  startAt,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { parseCustomer, type Customer } from '../lib/customers';
import { scopeDistributorId, type Scope } from '../lib/scope';
import { customersQuery, type CustomerFilters } from './useCustomersPage';
import { scopedQuery } from './scopedQuery';

function customersRef(companyId: string) {
  return collection(db, 'companies', companyId, 'customers');
}

/** Every customer in scope matching the filters, read from the server, ordered by name. */
export async function fetchCustomers(
  companyId: string,
  scope: Scope,
  filters: CustomerFilters,
): Promise<Customer[]> {
  const snapshot = await getDocsFromServer(customersQuery(companyId, scope, filters));
  return snapshot.docs.map((item) => parseCustomer(item.id, item.data()));
}

const SEARCH_LIMIT = 20;
// The highest code point, so a range query matches everything that starts with the prefix.
const PREFIX_END = '';

/**
 * Finds customers by the start of their name or by exact code, for pickers.
 * Runs on the server so it works across all pages of a large list.
 */
export async function searchCustomers(
  companyId: string,
  scope: Scope,
  text: string,
): Promise<Customer[]> {
  const prefix = text.trim().toLowerCase();
  if (prefix.length < 2) return [];
  const base = scopedQuery(customersRef(companyId), scope);
  const [byName, byCode] = await Promise.all([
    getDocsFromServer(
      query(
        base,
        orderBy('nameLower'),
        startAt(prefix),
        endAt(prefix + PREFIX_END),
        limit(SEARCH_LIMIT),
      ),
    ),
    getDocsFromServer(query(base, where('code', '==', text.trim().toUpperCase()), limit(5))),
  ]);
  const found = new Map<string, Customer>();
  for (const item of [...byCode.docs, ...byName.docs]) {
    found.set(item.id, parseCustomer(item.id, item.data()));
  }
  return [...found.values()];
}

/** Opening balances already recorded for a distributor's customers, by customer id (cents). */
export async function fetchOpenings(companyId: string, scope: Scope): Promise<Map<string, number>> {
  const distributorId = scopeDistributorId(scope);
  const base = collection(db, 'companies', companyId, 'balanceAdjustments');
  const snapshot = await getDocsFromServer(
    query(
      distributorId === null ? base : query(base, where('distributorId', '==', distributorId)),
      where('type', '==', 'opening'),
    ),
  );
  const openings = new Map<string, number>();
  for (const item of snapshot.docs) {
    const data = item.data();
    const customerId: unknown = data.customerId;
    const amount: unknown = data.amount;
    if (typeof customerId === 'string' && typeof amount === 'number') {
      openings.set(customerId, (openings.get(customerId) ?? 0) + amount);
    }
  }
  return openings;
}
