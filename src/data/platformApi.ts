import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import { isRecord, readInt, readText } from '../lib/readers';

export type DemoResetResult = {
  companyId: string;
  ownerEmail: string;
  ownerPassword: string;
  counts: { distributors: number; products: number; customers: number; orders: number };
};

const resetCall = httpsCallable<Record<string, never>, unknown>(functions, 'resetDemoCompany');

/** Platform admins only: deletes and rebuilds the demo company. */
export async function resetDemoCompany(): Promise<DemoResetResult> {
  const raw = (await resetCall({})).data;
  const data = isRecord(raw) ? raw : {};
  const counts = isRecord(data.counts) ? data.counts : {};
  return {
    companyId: readText(data, 'companyId'),
    ownerEmail: readText(data, 'ownerEmail'),
    ownerPassword: readText(data, 'ownerPassword'),
    counts: {
      distributors: readInt(counts, 'distributors', 0),
      products: readInt(counts, 'products', 0),
      customers: readInt(counts, 'customers', 0),
      orders: readInt(counts, 'orders', 0),
    },
  };
}
