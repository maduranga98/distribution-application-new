import { FieldValue, type DocumentReference, type Transaction } from 'firebase-admin/firestore';
import { entryId, type CashEntry } from './plan';

/** The cash book entry document for an entry; its id is built from the kind and the source. */
export function entryRef(companyRef: DocumentReference, entry: CashEntry): DocumentReference {
  return companyRef.collection('cashbook').doc(entryId(entry.kind, entry.refId));
}

/**
 * Writes an entry inside a transaction. `create` fails if the entry exists, so a
 * caller that already guards against a repeat (a closing approved once, a
 * shortage resolved once) can never double it, and a bug cannot silently overwrite one.
 */
export function createEntry(
  tx: Transaction,
  companyRef: DocumentReference,
  entry: CashEntry,
  by: string,
): void {
  tx.create(entryRef(companyRef, entry), {
    ...entry,
    createdBy: by,
    createdAt: FieldValue.serverTimestamp(),
  });
}
