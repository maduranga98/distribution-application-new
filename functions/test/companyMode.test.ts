import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import functionsTest from 'firebase-functions-test';
import { beforeEach, describe, expect, it } from 'vitest';
import { setCompanyMode } from '../src/companyMode';

// Runs against the Firestore emulator: npm run test:emulator (from the repo root).
const testEnv = functionsTest({ projectId: 'demo-company-mode' });
if (getApps().length === 0) initializeApp({ projectId: 'demo-company-mode' });
const db = getFirestore();
const call = testEnv.wrap(setCompanyMode);

const owner = { uid: 'u1', token: { companyId: 'acme', role: 'owner', email: 'o@acme.test' } };

function request(data: unknown, auth: unknown = owner) {
  // The wrapper accepts a partial request; auth and data are what the function reads.
  return call({ data, auth } as unknown as Parameters<typeof call>[0]);
}

async function reset(mode: string, distributorIds: string[]) {
  await fetch(
    `http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/demo-company-mode/databases/(default)/documents`,
    { method: 'DELETE' },
  );
  await db.doc('companies/acme').set({ name: 'Acme', settings: { mode } });
  for (const id of distributorIds) {
    await db.doc(`companies/acme/distributors/${id}`).set({ name: id });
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

describe('setCompanyMode', () => {
  beforeEach(() => reset('principal', []));

  it('switches the mode and writes an audit entry', async () => {
    await request({ mode: 'direct', confirmation: ' Direct ' });
    const company = await db.doc('companies/acme').get();
    expect(company.get('settings.mode')).toBe('direct');
    const log = await db.collection('companies/acme/auditLog').get();
    expect(log.size).toBe(1);
    expect(log.docs[0]?.data()).toMatchObject({
      what: 'settings.mode',
      who: { uid: 'u1', role: 'owner' },
      old: { mode: 'principal' },
      new: { mode: 'direct' },
    });
  });

  it('allows a self distributor but blocks any other', async () => {
    await reset('principal', ['self']);
    expect(await code(request({ mode: 'direct', confirmation: 'direct' }))).toBe('ok');
    await reset('principal', ['self', 'd1']);
    expect(await code(request({ mode: 'direct', confirmation: 'direct' }))).toBe(
      'failed-precondition',
    );
    const company = await db.doc('companies/acme').get();
    expect(company.get('settings.mode')).toBe('principal');
  });

  it('needs the typed confirmation', async () => {
    expect(await code(request({ mode: 'direct', confirmation: 'yes' }))).toBe('invalid-argument');
    expect(await code(request({ mode: 'weird', confirmation: 'weird' }))).toBe('invalid-argument');
  });

  it('refuses a no-op change', async () => {
    expect(await code(request({ mode: 'principal', confirmation: 'principal' }))).toBe(
      'failed-precondition',
    );
  });

  it('is for owners and managers signed in with a company', async () => {
    const store = { uid: 'u2', token: { companyId: 'acme', role: 'store' } };
    const noCompany = { uid: 'u3', token: { role: 'owner' } };
    const data = { mode: 'direct', confirmation: 'direct' };
    expect(await code(request(data, store))).toBe('permission-denied');
    expect(await code(request(data, noCompany))).toBe('permission-denied');
    expect(await code(call({ data } as unknown as Parameters<typeof call>[0]))).toBe(
      'unauthenticated',
    );
    const manager = { uid: 'u4', token: { companyId: 'acme', role: 'manager' } };
    expect(await code(request(data, manager))).toBe('ok');
  });

  it('only changes the caller’s own company', async () => {
    await db.doc('companies/other').set({ name: 'Other', settings: { mode: 'principal' } });
    await request({ mode: 'direct', confirmation: 'direct' });
    const other = await db.doc('companies/other').get();
    expect(other.get('settings.mode')).toBe('principal');
  });
});
