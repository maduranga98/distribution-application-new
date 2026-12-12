/**
 * Test-side helpers: talk to the emulators directly (never to a real project)
 * to create the platform admin, call callables and read the data the UI wrote.
 */
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb, callCallable, ensurePlatformAdmin, signIn } from '../scripts/emulator-client';

export { adminDb, callCallable, signIn };

export const PLATFORM_ADMIN = { email: 'platform-admin@example.com', password: 'Admin-Local-1234' };

export type CreatedCompany = {
  companyId: string;
  ownerUid: string;
  ownerEmail: string;
  temporaryPassword: string;
};

/** The platform administrator creates a company through the createCompany callable. */
export async function createCompanyAsPlatformAdmin(input: {
  name: string;
  mode: 'principal' | 'direct';
  invoicePrefix: string;
  ownerEmail: string;
  ownerName: string;
}): Promise<CreatedCompany> {
  await ensurePlatformAdmin(PLATFORM_ADMIN.email, PLATFORM_ADMIN.password);
  const token = await signIn(PLATFORM_ADMIN.email, PLATFORM_ADMIN.password);
  return callCallable<CreatedCompany>('createCompany', { plan: 'standard', ...input }, token);
}

export function company(companyId: string) {
  return adminDb().doc(`companies/${companyId}`);
}

/** Waits until `read` returns a value that satisfies `done`; derived data is written by triggers a moment later. */
export async function eventually<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean,
  what: string,
  timeoutMs = 30_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: T | undefined;
  for (;;) {
    last = await read();
    if (done(last)) return last;
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${what}. Last value: ${JSON.stringify(last)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
}

/** On-hand quantity of a product at a location (store_{id}, dist_{id}, transit_{grnId}). */
export async function stockAt(
  companyId: string,
  location: string,
  productId: string,
): Promise<number> {
  const snap = await company(companyId)
    .collection('stockBalances')
    .doc(`${location}_${productId}`)
    .get();
  const qty: unknown = snap.get('qty');
  return typeof qty === 'number' ? qty : 0;
}

export async function balanceOf(
  companyId: string,
  collection: 'customers' | 'distributors',
  id: string,
): Promise<number> {
  const snap = await company(companyId).collection(collection).doc(id).get();
  const balance: unknown = snap.get('balance');
  return typeof balance === 'number' ? balance : 0;
}

export function toDate(value: unknown): Date | null {
  return value instanceof Timestamp ? value.toDate() : null;
}

/** The document id of the first document in a company collection whose `field` equals `value`. */
export async function idWhere(
  companyId: string,
  collection: string,
  field: string,
  value: string,
): Promise<string> {
  const snap = await company(companyId)
    .collection(collection)
    .where(field, '==', value)
    .limit(1)
    .get();
  const doc = snap.docs[0];
  if (!doc) throw new Error(`No ${collection} with ${field} = ${value}`);
  return doc.id;
}
