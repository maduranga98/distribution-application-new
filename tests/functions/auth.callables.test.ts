import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  CallableError,
  adminAuth,
  adminDb,
  callCallable,
  ensurePlatformAdmin,
  signIn,
} from '../../scripts/emulator-client';

type CompanyResult = {
  companyId: string;
  ownerUid: string;
  ownerEmail: string;
  temporaryPassword: string;
};
type UserResult = { uid: string; email: string; role: string; temporaryPassword: string };

const ADMIN_EMAIL = 'platform-admin@test.dev';
const ADMIN_PASSWORD = 'Admin-Test-1234';
const run = randomUUID().slice(0, 8);
const email = (name: string) => `${name}-${run}@test.dev`;
let codeCounter = 0;
/** A fresh rep code (T01, T02, ...): companies are new for every run. */
const code = () => `T${String(++codeCounter).padStart(2, '0')}`;

let adminToken: string;
let companyA: CompanyResult;
let companyB: CompanyResult;
let ownerA: string;
let ownerB: string;

async function rejects(promise: Promise<unknown>, status: string): Promise<void> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(CallableError);
  expect((error as CallableError).status).toBe(status);
}

async function create(token: string, data: Record<string, unknown>): Promise<UserResult> {
  return callCallable<UserResult>('createUser', data, token);
}

/** Creates a user and returns a signed-in ID token for them. */
async function createAndSignIn(
  token: string,
  data: Record<string, unknown> & ({ email: string } | { repCode: string }),
): Promise<{ result: UserResult; token: string }> {
  const result = await create(token, { displayName: 'Test User', ...data });
  // For a rep, `result.email` is the synthetic {repCode}@{companyId}.rep.local login.
  return { result, token: await signIn(result.email, result.temporaryPassword) };
}

beforeAll(async () => {
  await ensurePlatformAdmin(ADMIN_EMAIL, ADMIN_PASSWORD);
  adminToken = await signIn(ADMIN_EMAIL, ADMIN_PASSWORD);

  const base = { mode: 'principal', plan: 'standard', ownerName: 'Owner' };
  companyA = await callCallable<CompanyResult>(
    'createCompany',
    { ...base, name: 'Company A', invoicePrefix: 'aa', ownerEmail: email('owner-a') },
    adminToken,
  );
  companyB = await callCallable<CompanyResult>(
    'createCompany',
    { ...base, name: 'Company B', invoicePrefix: 'bb', ownerEmail: email('owner-b') },
    adminToken,
  );
  ownerA = await signIn(companyA.ownerEmail, companyA.temporaryPassword);
  ownerB = await signIn(companyB.ownerEmail, companyB.temporaryPassword);

  const db = adminDb();
  const seedDistributor = (companyId: string, id: string) =>
    db.doc(`companies/${companyId}/distributors/${id}`).set({ name: id, active: true });
  await Promise.all([
    seedDistributor(companyA.companyId, 'dist-1'),
    seedDistributor(companyA.companyId, 'dist-2'),
    seedDistributor(companyB.companyId, 'dist-b'),
    db
      .doc(`companies/${companyA.companyId}/vehicles/veh-1`)
      .set({ distributorId: 'dist-1', active: true }),
    db
      .doc(`companies/${companyA.companyId}/vehicles/veh-2`)
      .set({ distributorId: 'dist-2', active: true }),
  ]);
});

describe('createCompany', () => {
  it('is for platform admins only', async () => {
    await rejects(callCallable('createCompany', { name: 'X' }), 'UNAUTHENTICATED');
    await rejects(
      callCallable(
        'createCompany',
        {
          name: 'Nope',
          mode: 'principal',
          invoicePrefix: 'NO',
          ownerName: 'No',
          ownerEmail: email('no'),
        },
        ownerA,
      ),
      'PERMISSION_DENIED',
    );
  });

  it('writes the company, settings, owner document and owner claims', async () => {
    const snapshot = await adminDb().doc(`companies/${companyA.companyId}`).get();
    expect(snapshot.data()).toMatchObject({
      name: 'Company A',
      mode: 'principal',
      invoicePrefix: 'AA',
      timezone: 'Asia/Colombo',
      plan: 'standard',
      settings: {
        mode: 'principal',
        allowNegativeStock: false,
        vatRate: 18,
        defaultPaymentTermsDays: 30,
        attendanceRequired: true,
        creditLimitMode: 'warn',
        maxRepDiscountPercent: 5,
        allowFreeReturns: false,
      },
    });
    expect(typeof snapshot.get('settings.smsTemplate')).toBe('string');

    const ownerDoc = await adminDb()
      .doc(`companies/${companyA.companyId}/users/${companyA.ownerUid}`)
      .get();
    expect(ownerDoc.data()).toMatchObject({
      role: 'owner',
      active: true,
      email: companyA.ownerEmail,
    });

    const owner = await adminAuth().getUser(companyA.ownerUid);
    expect(owner.customClaims).toEqual({ companyId: companyA.companyId, role: 'owner' });
    expect(companyA.temporaryPassword.length).toBeGreaterThanOrEqual(12);
  });

  it('does not create a self distributor in principal mode', async () => {
    const distributors = await adminDb()
      .collection(`companies/${companyB.companyId}/distributors`)
      .listDocuments();
    expect(distributors.map((d) => d.id)).not.toContain('self');
  });

  it("creates the self distributor and a default store in 'direct' mode", async () => {
    const direct = await callCallable<CompanyResult>(
      'createCompany',
      {
        name: 'Direct Co',
        mode: 'direct',
        invoicePrefix: 'DC',
        ownerName: 'Direct Owner',
        ownerEmail: email('owner-direct'),
      },
      adminToken,
    );
    const db = adminDb();
    const self = await db.doc(`companies/${direct.companyId}/distributors/self`).get();
    expect(self.exists).toBe(true);
    const stores = await db.collection(`companies/${direct.companyId}/stores`).get();
    expect(stores.size).toBe(1);
    expect(stores.docs[0]?.get('distributorId')).toBe('self');
  });

  it('creates a default store in principal mode too', async () => {
    const stores = await adminDb().collection(`companies/${companyB.companyId}/stores`).get();
    expect(stores.size).toBe(1);
    expect(stores.docs[0]?.data()).toMatchObject({
      name: 'Main store',
      code: 'MAIN',
      isDefault: true,
      active: true,
      distributorId: null,
    });
  });

  it('rejects a duplicate owner email and leaves no company behind', async () => {
    const before = (await adminDb().collection('companies').get()).size;
    await rejects(
      callCallable(
        'createCompany',
        {
          name: 'Dup',
          mode: 'principal',
          invoicePrefix: 'DP',
          ownerName: 'Dup',
          ownerEmail: companyA.ownerEmail,
        },
        adminToken,
      ),
      'ALREADY_EXISTS',
    );
    expect((await adminDb().collection('companies').get()).size).toBe(before);
  });
});

describe('createUser role rules', () => {
  it('lets an owner create a manager with company claims and returns a usable password', async () => {
    const { result, token } = await createAndSignIn(ownerA, {
      email: email('manager-1'),
      role: 'manager',
    });
    expect(result.role).toBe('manager');
    expect(token).toBeTruthy();
    const user = await adminAuth().getUser(result.uid);
    expect(user.customClaims).toEqual({ companyId: companyA.companyId, role: 'manager' });
    const doc = await adminDb().doc(`companies/${companyA.companyId}/users/${result.uid}`).get();
    expect(doc.data()).toMatchObject({
      role: 'manager',
      active: true,
      createdBy: companyA.ownerUid,
    });
  });

  it('lets only owners create managers', async () => {
    const { token: manager } = await createAndSignIn(ownerA, {
      email: email('manager-2'),
      role: 'manager',
    });
    await rejects(
      create(manager, { email: email('m3'), displayName: 'Test User', role: 'manager' }),
      'PERMISSION_DENIED',
    );
    await rejects(
      create(manager, { email: email('o2'), displayName: 'Test User', role: 'owner' }),
      'INVALID_ARGUMENT',
    );
    const store = await create(manager, {
      email: email('store-1'),
      displayName: 'Test User',
      role: 'store',
    });
    expect(store.role).toBe('store');
  });

  it('ignores a companyId in the payload and always uses the caller company', async () => {
    const result = await create(ownerA, {
      email: email('manager-3'),
      displayName: 'Test User',
      role: 'manager',
      companyId: companyB.companyId,
    });
    const user = await adminAuth().getUser(result.uid);
    expect(user.customClaims?.companyId).toBe(companyA.companyId);
  });

  it('lets a distributor create reps for its own distributor only', async () => {
    const { token: distributor } = await createAndSignIn(ownerA, {
      email: email('dist-user-1'),
      role: 'distributor',
      distributorId: 'dist-1',
    });

    const rep = await create(distributor, {
      repCode: code(),
      displayName: 'Rep',
      role: 'rep',
    });
    const claims = (await adminAuth().getUser(rep.uid)).customClaims;
    expect(claims).toEqual({ companyId: companyA.companyId, role: 'rep', distributorId: 'dist-1' });

    await rejects(
      create(distributor, {
        repCode: code(),
        displayName: 'Rep',
        role: 'rep',
        distributorId: 'dist-2',
      }),
      'PERMISSION_DENIED',
    );
    await rejects(
      create(distributor, { email: email('store-x'), displayName: 'Test User', role: 'store' }),
      'PERMISSION_DENIED',
    );
    await rejects(
      create(distributor, {
        email: email('dist-x'),
        displayName: 'Test User',
        role: 'distributor',
        distributorId: 'dist-1',
      }),
      'PERMISSION_DENIED',
    );
  });

  it('validates the distributor and vehicle against the company', async () => {
    // A distributor from another company does not exist here.
    await rejects(
      create(ownerA, {
        repCode: code(),
        displayName: 'Test User',
        role: 'rep',
        distributorId: 'dist-b',
      }),
      'INVALID_ARGUMENT',
    );
    // Principal mode needs an explicit distributor.
    await rejects(
      create(ownerA, { repCode: code(), displayName: 'Test User', role: 'rep' }),
      'INVALID_ARGUMENT',
    );
    // The vehicle must belong to the rep's distributor.
    await rejects(
      create(ownerA, {
        repCode: code(),
        displayName: 'Test User',
        role: 'rep',
        distributorId: 'dist-1',
        vehicleId: 'veh-2',
      }),
      'INVALID_ARGUMENT',
    );
    const rep = await create(ownerA, {
      repCode: code(),
      displayName: 'Test User',
      role: 'rep',
      distributorId: 'dist-1',
      vehicleId: 'veh-1',
    });
    expect((await adminAuth().getUser(rep.uid)).customClaims).toEqual({
      companyId: companyA.companyId,
      role: 'rep',
      distributorId: 'dist-1',
      vehicleId: 'veh-1',
    });
  });

  it('refuses reps, store users and signed-out callers', async () => {
    const { token: rep } = await createAndSignIn(ownerA, {
      repCode: code(),
      role: 'rep',
      distributorId: 'dist-1',
    });
    await rejects(
      create(rep, {
        repCode: code(),
        displayName: 'Test User',
        role: 'rep',
        distributorId: 'dist-1',
      }),
      'PERMISSION_DENIED',
    );
    const { token: store } = await createAndSignIn(ownerA, {
      email: email('store-2'),
      role: 'store',
    });
    await rejects(
      create(store, {
        repCode: code(),
        displayName: 'Test User',
        role: 'rep',
        distributorId: 'dist-1',
      }),
      'PERMISSION_DENIED',
    );
    await rejects(
      callCallable('createUser', { repCode: code(), displayName: 'Test User', role: 'rep' }),
      'UNAUTHENTICATED',
    );
  });

  it('rejects a duplicate email and a company-less caller', async () => {
    await rejects(
      create(ownerA, { email: companyA.ownerEmail, displayName: 'Dup', role: 'store' }),
      'ALREADY_EXISTS',
    );
    // A platform admin has no company, so it cannot create company users.
    await rejects(
      create(adminToken, { email: email('x4'), displayName: 'Test User', role: 'store' }),
      'PERMISSION_DENIED',
    );
  });

  it('creates a direct-mode rep on the self distributor by default', async () => {
    const direct = await callCallable<CompanyResult>(
      'createCompany',
      {
        name: 'Direct 2',
        mode: 'direct',
        invoicePrefix: 'D2',
        ownerName: 'Direct Owner',
        ownerEmail: email('owner-d2'),
      },
      adminToken,
    );
    const token = await signIn(direct.ownerEmail, direct.temporaryPassword);
    const rep = await create(token, {
      repCode: code(),
      displayName: 'Test User',
      role: 'rep',
    });
    expect((await adminAuth().getUser(rep.uid)).customClaims).toMatchObject({
      distributorId: 'self',
    });
    await rejects(
      create(token, {
        repCode: code(),
        displayName: 'Test User',
        role: 'rep',
        distributorId: 'dist-1',
      }),
      'INVALID_ARGUMENT',
    );
  });
});

describe('setUserActive', () => {
  it('disables a user, ends their sign-in and mirrors the state on the document', async () => {
    const target = await create(ownerA, {
      email: email('victim'),
      displayName: 'Test User',
      role: 'store',
    });
    const result = await callCallable<{ active: boolean }>(
      'setUserActive',
      { uid: target.uid, active: false },
      ownerA,
    );
    expect(result.active).toBe(false);
    expect((await adminAuth().getUser(target.uid)).disabled).toBe(true);
    const doc = await adminDb().doc(`companies/${companyA.companyId}/users/${target.uid}`).get();
    expect(doc.get('active')).toBe(false);
    await expect(signIn(email('victim'), target.temporaryPassword)).rejects.toThrow();

    await callCallable('setUserActive', { uid: target.uid, active: true }, ownerA);
    expect((await adminAuth().getUser(target.uid)).disabled).toBe(false);
    await expect(signIn(email('victim'), target.temporaryPassword)).resolves.toBeTruthy();
  });

  it("cannot reach another company's users", async () => {
    await rejects(
      callCallable('setUserActive', { uid: companyB.ownerUid, active: false }, ownerA),
      'NOT_FOUND',
    );
    await rejects(
      callCallable('setUserActive', { uid: companyA.ownerUid, active: false }, ownerB),
      'NOT_FOUND',
    );
    expect((await adminAuth().getUser(companyB.ownerUid)).disabled).toBe(false);
  });

  it('protects owners and the caller themselves', async () => {
    await rejects(
      callCallable('setUserActive', { uid: companyA.ownerUid, active: false }, ownerA),
      'PERMISSION_DENIED',
    );
    const { result, token: manager } = await createAndSignIn(ownerA, {
      email: email('manager-4'),
      role: 'manager',
    });
    await rejects(
      callCallable('setUserActive', { uid: companyA.ownerUid, active: false }, manager),
      'PERMISSION_DENIED',
    );
    await rejects(
      callCallable('setUserActive', { uid: result.uid, active: false }, manager),
      'PERMISSION_DENIED',
    );
  });

  it('lets only an owner disable a manager, and a distributor only its own reps', async () => {
    const manager = await create(ownerA, {
      email: email('manager-5'),
      displayName: 'Test User',
      role: 'manager',
    });
    const { token: otherManager } = await createAndSignIn(ownerA, {
      email: email('manager-6'),
      role: 'manager',
    });
    await rejects(
      callCallable('setUserActive', { uid: manager.uid, active: false }, otherManager),
      'PERMISSION_DENIED',
    );

    const { token: distributor } = await createAndSignIn(ownerA, {
      email: email('dist-user-2'),
      role: 'distributor',
      distributorId: 'dist-1',
    });
    const ownRep = await create(distributor, {
      repCode: code(),
      displayName: 'Test User',
      role: 'rep',
    });
    const otherRep = await create(ownerA, {
      repCode: code(),
      displayName: 'Test User',
      role: 'rep',
      distributorId: 'dist-2',
    });
    await rejects(
      callCallable('setUserActive', { uid: otherRep.uid, active: false }, distributor),
      'PERMISSION_DENIED',
    );
    await expect(
      callCallable('setUserActive', { uid: ownRep.uid, active: false }, distributor),
    ).resolves.toMatchObject({ active: false });
  });
});
