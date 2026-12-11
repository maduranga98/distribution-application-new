import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';

/**
 * The SMS hook of sendGrn.
 *
 * The Dialog SMS service is built separately (prompt 12). Until it exists this
 * module only needs a way to hand it a message, so it talks to a small port:
 * `SmsPort`. The default port, `queueSms`, writes the message to
 * companies/{companyId}/smsOutbox/{id} with status 'queued'. The Dialog sender
 * picks queued messages up from there, or replaces the port with a direct call.
 * Nothing in this file knows how a message is delivered.
 */

export type SmsMessage = {
  /** Deterministic id, so the same event never queues two messages. */
  id: string;
  /** Destination in +947XXXXXXXX form, as stored on the distributor. */
  to: string;
  text: string;
  refType: 'grn';
  refId: string;
};

export type SmsPort = (db: Firestore, companyId: string, message: SmsMessage) => Promise<void>;

const ALREADY_EXISTS = 6;

/** Default port: a queued document in the company's SMS outbox. A repeat of the same id is ignored. */
export const queueSms: SmsPort = async (db, companyId, message) => {
  try {
    await db.doc(`companies/${companyId}/smsOutbox/${message.id}`).create({
      to: message.to,
      text: message.text,
      refType: message.refType,
      refId: message.refId,
      source: 'grn.sent',
      status: 'queued',
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code: unknown }).code
        : null;
    if (code !== ALREADY_EXISTS) throw error;
  }
};

/** The text sent to the distributor: 'GRN GRN-000012 sent, 3 items'. */
export function grnSentText(grnNo: string, itemCount: number): string {
  return `GRN ${grnNo} sent, ${itemCount} ${itemCount === 1 ? 'item' : 'items'}`;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export type GrnSmsOutcome = 'queued' | 'disabled' | 'no_number';

/**
 * Sends the "GRN sent" SMS when the company has switched it on
 * (settings.smsEnabled and settings.smsGrnSent). It never throws: a failed SMS
 * must not undo a GRN that has already moved stock. Failures are logged.
 */
export async function notifyGrnSent(
  db: Firestore,
  companyId: string,
  grn: { id: string; grnNo: string; distributorId: string; itemCount: number },
  port: SmsPort = queueSms,
): Promise<GrnSmsOutcome | 'failed'> {
  try {
    const companySnap = await db.doc(`companies/${companyId}`).get();
    const enabled =
      companySnap.get('settings.smsEnabled') === true &&
      companySnap.get('settings.smsGrnSent') === true;
    if (!enabled) return 'disabled';

    const distributor = await db
      .doc(`companies/${companyId}/distributors/${grn.distributorId}`)
      .get();
    const to = textOf(distributor.get('smsNumber')) || textOf(distributor.get('phone'));
    if (to === '') return 'no_number';

    await port(db, companyId, {
      id: `grn_${grn.id}_sent`,
      to,
      text: grnSentText(grn.grnNo, grn.itemCount),
      refType: 'grn',
      refId: grn.id,
    });
    return 'queued';
  } catch (error) {
    logger.error('GRN SMS failed', { companyId, grnId: grn.id, error });
    return 'failed';
  }
}
