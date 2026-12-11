import { collection, doc, serverTimestamp, type WriteBatch } from 'firebase/firestore';
import { db } from '../firebase';
import type { Role } from '../lib/access';
import type { Scalar } from '../lib/settings';

export type AuditActor = {
  uid: string;
  email: string | null;
  displayName: string | null;
  role: Role;
};

export type AuditEntry = {
  /** What happened, e.g. 'distributor.create'. */
  what: string;
  old: Record<string, Scalar>;
  new: Record<string, Scalar>;
  /** Extra identifying fields, e.g. the distributor the entry is about. */
  extra?: Record<string, string>;
};

/** The `who` record stored on audit and price history entries. */
export function actorRecord(actor: AuditActor): {
  uid: string;
  email: string;
  name: string;
  role: Role;
} {
  return {
    uid: actor.uid,
    email: actor.email ?? '',
    name: actor.displayName ?? '',
    role: actor.role,
  };
}

/**
 * Adds a create-only audit entry (who, what, old, new) at
 * companies/{companyId}/auditLog to a batch, so it commits atomically with the
 * change it describes. The firestore rules require `at` to be the server time.
 */
export function addAuditEntry(
  batch: WriteBatch,
  companyId: string,
  actor: AuditActor,
  entry: AuditEntry,
): void {
  batch.set(doc(collection(db, 'companies', companyId, 'auditLog')), {
    ...entry.extra,
    at: serverTimestamp(),
    what: entry.what,
    who: actorRecord(actor),
    old: entry.old,
    new: entry.new,
  });
}
