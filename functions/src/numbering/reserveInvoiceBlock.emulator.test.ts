import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import { BLOCK_SIZE, rangesOverlap, type BlockRange } from './blocks';
import { reserveBlock, type BlockRequester } from './reserveInvoiceBlock';

// Runs against the Firestore emulator: `npm run test:emulator` from the repo root.
const db = adminDb();
let companyId = '';
let rep: BlockRequester;

const device = (name: string) => `device-${name}-12345678`;

async function seedRep(
  repId: string,
  fields: Record<string, unknown> = {},
): Promise<BlockRequester> {
  await db.doc(`companies/${companyId}/users/${repId}`).set({
    role: 'rep',
    active: true,
    distributorId: 'd1',
    ...fields,
  });
  return { repId, companyId, distributorId: 'd1' };
}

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

async function storedBlocks(repId: string) {
  const snapshot = await db.collection(`companies/${companyId}/repCounters/${repId}/blocks`).get();
  return snapshot.docs.map((doc) => doc.data());
}

describe('reserveBlock (Firestore emulator)', () => {
  beforeEach(async () => {
    companyId = `co-${randomUUID()}`;
    await db.doc(`companies/${companyId}`).set({ name: 'Acme', active: true });
    rep = await seedRep('rep-1');
  });

  it('hands out consecutive blocks of 300 and records device, time and range', async () => {
    expect(await reserveBlock(db, rep, device('a'))).toEqual({ start: 1, end: 300 });
    expect(await reserveBlock(db, rep, device('a'))).toEqual({ start: 301, end: 600 });

    const blocks = (await storedBlocks('rep-1')).sort((a, b) => a.start - b.start);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({
      repId: 'rep-1',
      distributorId: 'd1',
      start: 1,
      end: 300,
      size: BLOCK_SIZE,
      deviceId: device('a'),
      status: 'active',
    });
    expect(blocks[0]?.reservedAt).toBeDefined();

    const counter = await db.doc(`companies/${companyId}/repCounters/rep-1`).get();
    expect(counter.get('lastEnd')).toBe(600);
    expect(counter.get('blockCount')).toBe(2);
  });

  it('never overlaps under concurrent reservations from several devices', async () => {
    const devices = ['a', 'b', 'c', 'd'].map(device);
    const ranges = await Promise.all(
      Array.from({ length: 24 }, (_, index) => reserveBlock(db, rep, devices[index % 4] as string)),
    );

    for (let i = 0; i < ranges.length; i += 1) {
      for (let j = i + 1; j < ranges.length; j += 1) {
        expect(rangesOverlap(ranges[i] as BlockRange, ranges[j] as BlockRange)).toBe(false);
      }
    }
    const starts = ranges.map((range) => range.start).sort((a, b) => a - b);
    expect(starts).toEqual(Array.from({ length: 24 }, (_, index) => index * BLOCK_SIZE + 1));

    const counter = await db.doc(`companies/${companyId}/repCounters/rep-1`).get();
    expect(counter.get('lastEnd')).toBe(24 * BLOCK_SIZE);
    expect(counter.get('blockCount')).toBe(24);
    expect(await storedBlocks('rep-1')).toHaveLength(24);

    const deviceDocs = await db
      .collection(`companies/${companyId}/repCounters/rep-1/devices`)
      .get();
    expect(deviceDocs.size).toBe(4);
    for (const doc of deviceDocs.docs) expect(doc.get('blockCount')).toBe(6);
  });

  it('keeps each rep on their own counter', async () => {
    const other = await seedRep('rep-2');
    const [a, b] = await Promise.all([
      reserveBlock(db, rep, device('a')),
      reserveBlock(db, other, device('b')),
    ]);
    expect(a).toEqual({ start: 1, end: 300 });
    expect(b).toEqual({ start: 1, end: 300 });
  });

  it('rejects an inactive rep, a missing rep and a user who is not a rep', async () => {
    const inactive = await seedRep('rep-off', { active: false });
    expect(await code(reserveBlock(db, inactive, device('a')))).toBe('permission-denied');
    expect(await code(reserveBlock(db, { ...rep, repId: 'nobody' }, device('a')))).toBe(
      'permission-denied',
    );
    const manager = await seedRep('mgr', { role: 'manager' });
    expect(await code(reserveBlock(db, manager, device('a')))).toBe('permission-denied');
    expect(await storedBlocks('rep-off')).toHaveLength(0);
  });

  it('rejects a revoked device but still serves the rep’s other devices', async () => {
    await reserveBlock(db, rep, device('lost'));
    await db
      .doc(`companies/${companyId}/repCounters/rep-1/devices/${device('lost')}`)
      .update({ revoked: true });

    expect(await code(reserveBlock(db, rep, device('lost')))).toBe('permission-denied');
    expect(await reserveBlock(db, rep, device('new'))).toEqual({ start: 301, end: 600 });
  });

  it('stops when the six-digit numbers run out', async () => {
    await db
      .doc(`companies/${companyId}/repCounters/rep-1`)
      .set({ lastEnd: 999_700, blockCount: 3333 });
    expect(await code(reserveBlock(db, rep, device('a')))).toBe('resource-exhausted');
  });

  it('refuses an inactive company', async () => {
    await db.doc(`companies/${companyId}`).update({ active: false });
    expect(await code(reserveBlock(db, rep, device('a')))).toBe('failed-precondition');
  });
});
