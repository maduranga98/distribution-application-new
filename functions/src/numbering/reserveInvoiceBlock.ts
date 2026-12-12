import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { z } from 'zod';
import { adminDb } from '../admin';
import { readCaller } from '../auth/caller';
import { parseInput } from '../auth/schemas';
import { nextBlockRange, type BlockRange } from './blocks';

const requestSchema = z.object({
  deviceId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{8,128}$/),
});

/** Transactions retry on contention; reps on several devices may ask at once. */
const MAX_ATTEMPTS = 25;

export type BlockRequester = {
  repId: string;
  companyId: string;
  distributorId: string;
};

/**
 * Allocates the next block of invoice numbers to a rep and records it.
 *
 * In one transaction it reads the rep, their counter and the device, then:
 * moves companies/{c}/repCounters/{repId}.lastEnd forward by one block, adds a
 * document to its `blocks` subcollection (range, deviceId, time) and upserts
 * the device under `devices`. Two blocks for one rep can never overlap because
 * every reservation reads and writes the same counter document.
 *
 * Rejects inactive reps, and devices that were revoked.
 */
export async function reserveBlock(
  db: Firestore,
  who: BlockRequester,
  deviceId: string,
): Promise<BlockRange> {
  const base = `companies/${who.companyId}`;
  const userRef = db.doc(`${base}/users/${who.repId}`);
  const counterRef = db.doc(`${base}/repCounters/${who.repId}`);
  const deviceRef = counterRef.collection('devices').doc(deviceId);
  const companyRef = db.doc(base);

  return db.runTransaction(
    async (tx) => {
      const [company, user, counter, device] = await Promise.all([
        tx.get(companyRef),
        tx.get(userRef),
        tx.get(counterRef),
        tx.get(deviceRef),
      ]);
      if (!company.exists || company.get('active') === false) {
        throw new HttpsError('failed-precondition', 'This company is not active.');
      }
      if (!user.exists || user.get('role') !== 'rep' || user.get('active') === false) {
        throw new HttpsError('permission-denied', 'This rep is not active.');
      }
      if (device.exists && device.get('revoked') === true) {
        throw new HttpsError('permission-denied', 'This device has been revoked.');
      }

      const lastEndValue: unknown = counter.get('lastEnd');
      const lastEnd =
        typeof lastEndValue === 'number' && Number.isInteger(lastEndValue) ? lastEndValue : 0;
      const countValue: unknown = counter.get('blockCount');
      const blockCount =
        typeof countValue === 'number' && Number.isInteger(countValue) ? countValue : 0;
      const deviceCountValue: unknown = device.get('blockCount');
      const deviceBlocks =
        typeof deviceCountValue === 'number' && Number.isInteger(deviceCountValue)
          ? deviceCountValue
          : 0;

      let range: BlockRange;
      try {
        range = nextBlockRange(lastEnd);
      } catch (error) {
        if (error instanceof RangeError) {
          throw new HttpsError('resource-exhausted', 'No invoice numbers are left for this rep.');
        }
        throw error;
      }

      const now = FieldValue.serverTimestamp();
      tx.set(
        counterRef,
        {
          repId: who.repId,
          distributorId: who.distributorId,
          lastEnd: range.end,
          blockCount: blockCount + 1,
          updatedAt: now,
        },
        { merge: true },
      );
      tx.create(counterRef.collection('blocks').doc(), {
        repId: who.repId,
        distributorId: who.distributorId,
        start: range.start,
        end: range.end,
        size: range.end - range.start + 1,
        deviceId,
        status: 'active',
        reservedAt: now,
      });
      tx.set(
        deviceRef,
        {
          deviceId,
          repId: who.repId,
          distributorId: who.distributorId,
          revoked: false,
          blockCount: deviceBlocks + 1,
          lastSeenAt: now,
          ...(device.exists ? {} : { firstSeenAt: now }),
        },
        { merge: true },
      );
      return range;
    },
    { maxAttempts: MAX_ATTEMPTS },
  );
}

/**
 * Called by the rep app when it needs invoice numbers. The rep is the caller:
 * the id, company and distributor all come from the verified token and the
 * request carries only the device id. Returns { start, end }.
 */
export const reserveInvoiceBlock = onCall<unknown, Promise<BlockRange>>(
  callable('reserveInvoiceBlock', async (request) => {
    const caller = readCaller(request);
    if (caller.role !== 'rep') throw new HttpsError('permission-denied', 'Only reps can do this.');
    if (!caller.distributorId) {
      throw new HttpsError('permission-denied', 'Your account has no distributor.');
    }
    const { deviceId } = parseInput(requestSchema, request.data);
    return reserveBlock(
      adminDb(),
      { repId: caller.uid, companyId: caller.companyId, distributorId: caller.distributorId },
      deviceId,
    );
  }),
);
