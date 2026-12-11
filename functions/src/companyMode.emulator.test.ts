import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { adminDb } from './admin';
import { changeCompanyMode, type ModeChangeActor } from './companyMode';

// Runs against the Firestore emulator: `npm run test:emulator` from the repo root.
const db = adminDb();
let companyId = '';

function actor(role: ModeChangeActor['role'] = 'owner'): ModeChangeActor {
  return { uid: 'u1', companyId, role, email: 'o@acme.test', name: 'Olivia' };
}

async function seed(mode: string, distributorIds: string[]) {
  await db.doc(`companies/${companyId}`).set({ name: 'Acme', mode, settings: { mode } });
  for (const id of distributorIds) {
    await db.doc(`companies/${companyId}/distributors/${id}`).set({ name: id });
  }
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

describe('changeCompanyMode (Firestore emulator)', () => {
  beforeEach(() => {
    companyId = `co-${randomUUID()}`;
  });

  it('switches both stored copies of the mode and writes an audit entry', async () => {
    await seed('principal', []);
    await changeCompanyMode(actor(), { mode: 'direct', confirmation: ' Direct ' }, db);
    const company = await db.doc(`companies/${companyId}`).get();
    expect(company.get('mode')).toBe('direct');
    expect(company.get('settings.mode')).toBe('direct');
    const log = await db.collection(`companies/${companyId}/auditLog`).get();
    expect(log.size).toBe(1);
    expect(log.docs[0]?.data()).toMatchObject({
      what: 'settings.mode',
      who: { uid: 'u1', role: 'owner', email: 'o@acme.test' },
      old: { mode: 'principal' },
      new: { mode: 'direct' },
    });
  });

  it('creates the self distributor when moving to direct', async () => {
    await seed('principal', []);
    await changeCompanyMode(actor(), { mode: 'direct', confirmation: 'direct' }, db);
    const self = await db.doc(`companies/${companyId}/distributors/self`).get();
    expect(self.exists).toBe(true);
    expect(self.get('isSelf')).toBe(true);
  });

  it('allows the self distributor but blocks any other', async () => {
    await seed('direct', ['self']);
    await changeCompanyMode(actor(), { mode: 'principal', confirmation: 'principal' }, db);
    await seed('principal', ['self', 'd1']);
    expect(
      await code(changeCompanyMode(actor(), { mode: 'direct', confirmation: 'direct' }, db)),
    ).toBe('failed-precondition');
    const company = await db.doc(`companies/${companyId}`).get();
    expect(company.get('settings.mode')).toBe('principal');
  });

  it('needs the typed confirmation and a known mode', async () => {
    await seed('principal', []);
    expect(
      await code(changeCompanyMode(actor(), { mode: 'direct', confirmation: 'yes' }, db)),
    ).toBe('invalid-argument');
    expect(await code(changeCompanyMode(actor(), { mode: 'x', confirmation: 'x' }, db))).toBe(
      'invalid-argument',
    );
  });

  it('refuses a no-op change', async () => {
    await seed('principal', []);
    expect(
      await code(changeCompanyMode(actor(), { mode: 'principal', confirmation: 'principal' }, db)),
    ).toBe('failed-precondition');
  });

  it('is for owners and managers only', async () => {
    await seed('principal', []);
    const input = { mode: 'direct', confirmation: 'direct' };
    expect(await code(changeCompanyMode(actor('store'), input, db))).toBe('permission-denied');
    expect(await code(changeCompanyMode(actor('distributor'), input, db))).toBe(
      'permission-denied',
    );
    expect(await code(changeCompanyMode(actor('manager'), input, db))).toBe('ok');
  });

  it('only touches the actor’s own company', async () => {
    await seed('principal', []);
    const otherId = `co-${randomUUID()}`;
    await db
      .doc(`companies/${otherId}`)
      .set({ name: 'Other', mode: 'principal', settings: { mode: 'principal' } });
    await changeCompanyMode(actor(), { mode: 'direct', confirmation: 'direct' }, db);
    expect((await db.doc(`companies/${otherId}`).get()).get('mode')).toBe('principal');
  });
});
