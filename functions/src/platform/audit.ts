import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { PlatformActor } from './guard';

export type AuditDetail = Record<string, string | number | boolean | null>;

export type AuditInput = {
  /** What happened, e.g. 'company.suspend'. */
  what: string;
  /** The company it is about; null for platform-level events. */
  companyId: string | null;
  actor: PlatformActor;
  detail?: AuditDetail;
};

/** The platformAuditLog document for an event. Entries are only ever created. */
export function auditData(input: AuditInput) {
  return {
    at: FieldValue.serverTimestamp(),
    what: input.what,
    companyId: input.companyId,
    actorUid: input.actor.uid,
    actorEmail: input.actor.email,
    detail: input.detail ?? {},
  };
}

/** Appends an entry to platformAuditLog. Never throws: an audit failure must not undo the action. */
export async function writeAudit(db: Firestore, input: AuditInput): Promise<void> {
  try {
    await db.collection('platformAuditLog').add(auditData(input));
  } catch {
    // The action has already happened; the log is best effort here.
  }
}
