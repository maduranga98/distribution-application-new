import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { parseCashEntry, parseExpense, type CashEntry, type Expense } from '../lib/cashbook';

/** Most rows a cash report reads; a longer range is cut and the report says so. */
export const CASH_REPORT_LIMIT = 5000;

export type Loaded<T> = { rows: T[]; truncated: boolean };

function range(
  companyId: string,
  name: 'cashbook' | 'expenses',
  distributorId: string | null,
  from: string,
  to: string,
) {
  const base = collection(db, 'companies', companyId, name);
  const filters = [where('date', '>=', from), where('date', '<=', to)];
  return query(
    distributorId === null ? base : query(base, where('distributorId', '==', distributorId)),
    ...filters,
    orderBy('date', 'asc'),
    limit(CASH_REPORT_LIMIT + 1),
  );
}

/** Cash book entries dated from..to (inclusive), for one distributor or, with null, every one (staff). */
export async function loadCashEntries(
  companyId: string,
  distributorId: string | null,
  from: string,
  to: string,
): Promise<Loaded<CashEntry>> {
  const snapshot = await getDocs(range(companyId, 'cashbook', distributorId, from, to));
  const rows = snapshot.docs.map((item) => parseCashEntry(item.id, item.data()));
  return { rows: rows.slice(0, CASH_REPORT_LIMIT), truncated: rows.length > CASH_REPORT_LIMIT };
}

/** Expenses dated from..to (inclusive), for one distributor or, with null, every one (staff). */
export async function loadExpenses(
  companyId: string,
  distributorId: string | null,
  from: string,
  to: string,
): Promise<Loaded<Expense>> {
  const snapshot = await getDocs(range(companyId, 'expenses', distributorId, from, to));
  const rows = snapshot.docs.map((item) => parseExpense(item.id, item.data()));
  return { rows: rows.slice(0, CASH_REPORT_LIMIT), truncated: rows.length > CASH_REPORT_LIMIT };
}
