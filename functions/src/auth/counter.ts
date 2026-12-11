import type { Firestore } from 'firebase-admin/firestore';
import { adminDb } from '../admin';

const COUNTER_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;

/**
 * Atomically increments companies/{companyId}/counters/{name} and returns the
 * new value (1 for the first call). Runs in a transaction, so concurrent and
 * retried callers (including scheduled jobs) never receive the same number.
 */
export async function nextCounter(
  companyId: string,
  name: string,
  db: Firestore = adminDb(),
): Promise<number> {
  if (!companyId) throw new Error('companyId is required');
  if (!COUNTER_NAME.test(name)) throw new Error(`Invalid counter name: ${name}`);
  const ref = db.doc(`companies/${companyId}/counters/${name}`);
  return db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    const current: unknown = snapshot.get('value');
    const next = (typeof current === 'number' && Number.isInteger(current) ? current : 0) + 1;
    tx.set(ref, { value: next }, { merge: true });
    return next;
  });
}

/** Human-readable document number, e.g. formatDocumentNumber('ORD', 123) is 'ORD-000123'. */
export function formatDocumentNumber(prefix: string, value: number): string {
  return `${prefix}-${String(value).padStart(6, '0')}`;
}
