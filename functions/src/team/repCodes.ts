import { FieldValue, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';

/** Firestore's ALREADY_EXISTS status, as the Admin SDK reports it on a failed create. */
const ALREADY_EXISTS = 6;

/**
 * companies/{companyId}/repCodes/{repCode}: one document per rep code ever
 * handed out. Creating the document is the uniqueness check, so two reps can
 * never get the same code even when two requests race. A deactivated rep keeps
 * their code because their invoices carry it. A code is given back only when a
 * rep changes it, which is allowed only before they have any invoice or block.
 */
export function repCodeRef(db: Firestore, companyId: string, repCode: string): DocumentReference {
  return db.doc(`companies/${companyId}/repCodes/${repCode}`);
}

/** Placeholder owner while the rep's Auth account is being created. */
export const PENDING_UID = 'pending';

/** Claims a rep code for `uid`. Throws already-exists when the code is taken. */
export async function reserveRepCode(
  db: Firestore,
  companyId: string,
  repCode: string,
  uid: string,
): Promise<void> {
  try {
    await repCodeRef(db, companyId, repCode).create({
      repCode,
      uid,
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (error) {
    if ((error as { code?: number }).code === ALREADY_EXISTS) {
      throw new HttpsError('already-exists', 'This rep code is already in use.');
    }
    throw error;
  }
}

/** Points a reserved code at the rep it was reserved for. */
export async function assignRepCode(
  db: Firestore,
  companyId: string,
  repCode: string,
  uid: string,
): Promise<void> {
  await repCodeRef(db, companyId, repCode).update({ uid });
}

/** Gives a reservation back; used only to undo a failed create or rename. */
export async function releaseRepCode(
  db: Firestore,
  companyId: string,
  repCode: string,
): Promise<void> {
  await repCodeRef(db, companyId, repCode).delete();
}

/**
 * Whether a rep's code is locked. It locks as soon as the rep has an invoice,
 * and also as soon as a device has reserved an invoice block for them: from
 * then on invoices may exist offline on a device that this server cannot see yet.
 */
export async function isRepCodeLocked(
  db: Firestore,
  companyId: string,
  repId: string,
): Promise<boolean> {
  const [invoices, counter] = await Promise.all([
    db
      .collection(`companies/${companyId}/invoices`)
      .where('repId', '==', repId)
      .limit(1)
      .get(),
    db.doc(`companies/${companyId}/repCounters/${repId}`).get(),
  ]);
  const blocks: unknown = counter.get('blockCount');
  return !invoices.empty || (typeof blocks === 'number' && blocks > 0);
}
