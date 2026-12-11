import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import {
  PENDING_UID,
  assignRepCode,
  isRepCodeLocked,
  releaseRepCode,
  repCodeRef,
  reserveRepCode,
} from './repCodes';

// Runs against the Firestore emulator: `npm run test:emulator` from the repo root.
const db = adminDb();
let companyId = '';

async function code(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return 'ok';
  } catch (error) {
    return typeof error === 'object' && error !== null && 'code' in error
      ? String(error.code)
      : 'unknown';
  }
}

describe('rep code reservation (Firestore emulator)', () => {
  beforeEach(() => {
    companyId = `co-${randomUUID()}`;
  });

  it('gives a code to exactly one of many concurrent requests', async () => {
    const outcomes = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        code(reserveRepCode(db, companyId, 'AB12', `uid-${index}`)),
      ),
    );
    expect(outcomes.filter((outcome) => outcome === 'ok')).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome === 'already-exists')).toHaveLength(11);
  });

  it('allows the same code in another company and different codes in one', async () => {
    await reserveRepCode(db, companyId, 'AB12', 'u1');
    await reserveRepCode(db, companyId, 'AB13', 'u2');
    await reserveRepCode(db, `co-${randomUUID()}`, 'AB12', 'u3');
  });

  it('points a pending reservation at its rep and releases it on request', async () => {
    await reserveRepCode(db, companyId, 'XYZ', PENDING_UID);
    await assignRepCode(db, companyId, 'XYZ', 'rep-9');
    expect((await repCodeRef(db, companyId, 'XYZ').get()).get('uid')).toBe('rep-9');

    await releaseRepCode(db, companyId, 'XYZ');
    expect(await code(reserveRepCode(db, companyId, 'XYZ', 'rep-10'))).toBe('ok');
  });

  it('locks a code once the rep has an invoice or a reserved block', async () => {
    expect(await isRepCodeLocked(db, companyId, 'rep-1')).toBe(false);

    await db.doc(`companies/${companyId}/repCounters/rep-1`).set({ blockCount: 1 });
    expect(await isRepCodeLocked(db, companyId, 'rep-1')).toBe(true);

    await db.doc(`companies/${companyId}/invoices/inv-1`).set({ repId: 'rep-2' });
    expect(await isRepCodeLocked(db, companyId, 'rep-2')).toBe(true);
    expect(await isRepCodeLocked(db, companyId, 'rep-3')).toBe(false);
  });
});
