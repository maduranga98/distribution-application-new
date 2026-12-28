import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import { companiesWithRepCode } from './findRepCompanies';
import { reserveRepCode } from './repCodes';

// Runs against the Firestore emulator: `npm run test:emulator` from the repo root.
const db = adminDb();
const freshCode = () => randomUUID().slice(0, 4).toUpperCase();

describe('companiesWithRepCode (Firestore emulator)', () => {
  it('returns every company that uses the code, and only those', async () => {
    const code = freshCode();
    const [first, second] = [`co-${randomUUID()}`, `co-${randomUUID()}`];
    await reserveRepCode(db, first, code, 'u1');
    await reserveRepCode(db, second, code, 'u2');
    await reserveRepCode(db, `co-${randomUUID()}`, `${code.slice(0, 3)}_`, 'u3');

    expect((await companiesWithRepCode(db, code)).sort()).toEqual([first, second].sort());
  });

  it('returns nothing for an unused code', async () => {
    expect(await companiesWithRepCode(db, freshCode())).toEqual([]);
  });
});
