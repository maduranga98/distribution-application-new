/**
 * Test-side helpers: talk to the emulators directly (never to a real project)
 * to create the platform admin, call callables and read the data the UI wrote.
 */
import { Timestamp } from 'firebase-admin/firestore';
import {
  PROJECT_ID,
  adminDb,
  callCallable,
  ensurePlatformAdmin,
  signIn,
} from '../scripts/emulator-client';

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

type RestValue =
  | { stringValue: string }
  | { integerValue: string }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { arrayValue: { values: RestValue[] } }
  | { mapValue: { fields: Record<string, RestValue> } };

type RestInput =
  string | number | boolean | Date | readonly RestInput[] | { [key: string]: unknown };

function toRestValue(value: RestInput): RestValue {
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return { integerValue: String(value) };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value))
    return { arrayValue: { values: (value as readonly RestInput[]).map(toRestValue) } };
  const fields: Record<string, RestValue> = {};
  for (const [key, inner] of Object.entries(value)) {
    fields[key] = toRestValue(inner as RestInput);
  }
  return { mapValue: { fields } };
}

/**
 * Creates a document the way a signed-in client would: through the Firestore
 * emulator's REST API with the user's ID token, so the security rules apply.
 * Returns the HTTP status (200 allowed, 403 refused by the rules).
 */
export async function clientCreate(
  idToken: string,
  path: string,
  data: Record<string, RestInput>,
): Promise<number> {
  const host = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080';
  const slash = path.lastIndexOf('/');
  const parent = path.slice(0, slash);
  const documentId = path.slice(slash + 1);
  const fields: Record<string, RestValue> = {};
  for (const [key, value] of Object.entries(data)) fields[key] = toRestValue(value);
  const response = await fetch(
    `http://${host}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${parent}?documentId=${encodeURIComponent(documentId)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ fields }),
    },
  );
  return response.status;
}

/**
 * Updates only the named fields of a document as the signed-in user (the REST
 * equivalent of a client updateDoc), and returns the HTTP status: 200 when the
 * rules allowed it, 403 when they refused.
 */
export async function clientUpdate(
  idToken: string,
  path: string,
  data: Record<string, RestInput>,
): Promise<number> {
  const host = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080';
  const fields: Record<string, RestValue> = {};
  for (const [key, value] of Object.entries(data)) fields[key] = toRestValue(value);
  const mask = Object.keys(data)
    .map((key) => `updateMask.fieldPaths=${encodeURIComponent(key)}`)
    .join('&');
  const response = await fetch(
    `http://${host}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${path}?${mask}&currentDocument.exists=true`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ fields }),
    },
  );
  return response.status;
}
