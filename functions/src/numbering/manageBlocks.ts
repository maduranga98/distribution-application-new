import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { z } from 'zod';
import { adminDb } from '../admin';
import { readCaller } from '../auth/caller';
import { loadCompanyMode } from '../auth/createUser';
import { canAdministerUsers, canManageScope } from '../auth/policy';
import { parseInput } from '../auth/schemas';
import { INVOICE_SEQUENCE_FIELD } from './blocks';

const id = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[^/]+$/);

const voidSchema = z.object({ repId: id, blockId: id });
const revokeSchema = z.object({ repId: id, deviceId: id, revoked: z.boolean().default(true) });

export type VoidBlockResult = { blockId: string; used: number; voided: number };
export type RevokeDeviceResult = { deviceId: string; revoked: boolean };

function distributorOf(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

/**
 * Marks an invoice block as void, for a lost device. Only the numbers not used
 * yet are given up: the invoices already inside the range stay valid. The number
 * of used invoices is counted now and kept on the block, so the screens can show
 * how many numbers were lost. A void block never comes back.
 */
export const voidInvoiceBlock = onCall<unknown, Promise<VoidBlockResult>>(
  callable('voidInvoiceBlock', async (request) => {
    const caller = readCaller(request);
    if (!canAdministerUsers(caller.role)) {
      throw new HttpsError('permission-denied', 'You cannot void invoice blocks.');
    }
    const { repId, blockId } = parseInput(voidSchema, request.data);
    const db = adminDb();
    await loadCompanyMode(db, caller);

    const blockRef = db.doc(`companies/${caller.companyId}/repCounters/${repId}/blocks/${blockId}`);
    const preview = await blockRef.get();
    if (!preview.exists) throw new HttpsError('not-found', 'Block not found.');
    if (!canManageScope(caller, distributorOf(preview.get('distributorId')))) {
      throw new HttpsError('permission-denied', 'You cannot change this block.');
    }
    const start = Number(preview.get('start'));
    const end = Number(preview.get('end'));

    const counted = await db
      .collection(`companies/${caller.companyId}/invoices`)
      .where('repId', '==', repId)
      .where(INVOICE_SEQUENCE_FIELD, '>=', start)
      .where(INVOICE_SEQUENCE_FIELD, '<=', end)
      .count()
      .get();
    const used = counted.data().count;
    const voided = Math.max(0, end - start + 1 - used);

    await db.runTransaction(async (tx) => {
      const block = await tx.get(blockRef);
      if (!block.exists) throw new HttpsError('not-found', 'Block not found.');
      if (block.get('status') === 'void') {
        throw new HttpsError('failed-precondition', 'This block is already void.');
      }
      tx.update(blockRef, {
        status: 'void',
        voidedAt: FieldValue.serverTimestamp(),
        voidedBy: caller.uid,
        usedAtVoid: used,
        voidedCount: voided,
      });
      tx.create(db.collection(`companies/${caller.companyId}/auditLog`).doc(), {
        at: FieldValue.serverTimestamp(),
        what: 'invoiceBlock.void',
        who: { uid: caller.uid, role: caller.role },
        old: { status: 'active' },
        new: { status: 'void', used, voided },
        repId,
        blockId,
      });
    });

    return { blockId, used, voided };
  }),
);

/**
 * Revokes a rep's device, so reserveInvoiceBlock refuses its deviceId from now
 * on, or restores it (revoked false). Blocks already reserved are not touched;
 * void them separately.
 */
export const revokeRepDevice = onCall<unknown, Promise<RevokeDeviceResult>>(
  callable('revokeRepDevice', async (request) => {
    const caller = readCaller(request);
    if (!canAdministerUsers(caller.role)) {
      throw new HttpsError('permission-denied', 'You cannot manage devices.');
    }
    const { repId, deviceId, revoked } = parseInput(revokeSchema, request.data);
    const db = adminDb();
    await loadCompanyMode(db, caller);

    const deviceRef = db.doc(
      `companies/${caller.companyId}/repCounters/${repId}/devices/${deviceId}`,
    );
    await db.runTransaction(async (tx) => {
      const device = await tx.get(deviceRef);
      if (!device.exists) throw new HttpsError('not-found', 'Device not found.');
      if (!canManageScope(caller, distributorOf(device.get('distributorId')))) {
        throw new HttpsError('permission-denied', 'You cannot change this device.');
      }
      tx.update(
        deviceRef,
        revoked
          ? { revoked: true, revokedAt: FieldValue.serverTimestamp(), revokedBy: caller.uid }
          : { revoked: false, restoredAt: FieldValue.serverTimestamp(), restoredBy: caller.uid },
      );
      tx.create(db.collection(`companies/${caller.companyId}/auditLog`).doc(), {
        at: FieldValue.serverTimestamp(),
        what: revoked ? 'repDevice.revoke' : 'repDevice.restore',
        who: { uid: caller.uid, role: caller.role },
        old: { revoked: !revoked },
        new: { revoked },
        repId,
        deviceId,
      });
    });

    return { deviceId, revoked };
  }),
);
