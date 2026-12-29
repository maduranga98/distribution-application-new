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

type CompanyResult = { companyId: string; ownerEmail: string; temporaryPassword: string };
type UserResult = {
  uid: string;
  email: string;
  role: string;
  repCode: string | null;
  temporaryPassword: string;
};
type Range = { start: number; end: number };

const ADMIN_EMAIL = 'platform-admin-team@test.dev';
const ADMIN_PASSWORD = 'Admin-Test-1234';
const run = randomUUID().slice(0, 8);
const email = (name: string) => `${name}-${run}@test.dev`;
let codeCounter = 0;
/** A fresh rep code (R01, R02, ...): companies are new for every run. */
const code = () => `R${String(++codeCounter).padStart(2, '0')}`;
const device = (name: string) => `device-${name}-12345678`;

let company: CompanyResult;
let otherCompany: CompanyResult;
let owner: string;
let otherOwner: string;
let distributor1: string;
let distributor2: string;

async function rejects(promise: Promise<unknown>, status: string): Promise<void> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(CallableError);
  expect((error as CallableError).status).toBe(status);
}

function call<T>(name: string, data: unknown, token: string): Promise<T> {
  return callCallable<T>(name, data, token);
}

function create(token: string, data: Record<string, unknown>): Promise<UserResult> {
  return call<UserResult>('createUser', { displayName: 'Test User', ...data }, token);
}

async function repSession(
  token: string,
  data: Record<string, unknown>,
): Promise<{ rep: UserResult; token: string }> {
  const rep = await create(token, {
    role: 'rep',
    repCode: code(),
    distributorId: 'dist-1',
    ...data,
  });
  return { rep, token: await signIn(rep.email, rep.temporaryPassword) };
}

const userDoc = (companyId: string, uid: string) =>
  adminDb().doc(`companies/${companyId}/users/${uid}`).get();

beforeAll(async () => {
  await ensurePlatformAdmin(ADMIN_EMAIL, ADMIN_PASSWORD);
  const admin = await signIn(ADMIN_EMAIL, ADMIN_PASSWORD);
  const base = { mode: 'principal', plan: 'standard', ownerName: 'Owner' };
  company = await callCallable<CompanyResult>(
    'createCompany',
    { ...base, name: 'Team Co', invoicePrefix: 'tc', ownerEmail: email('team-owner') },
    admin,
  );
  otherCompany = await callCallable<CompanyResult>(
    'createCompany',
    { ...base, name: 'Other Co', invoicePrefix: 'oc', ownerEmail: email('other-owner') },
    admin,
  );
  owner = await signIn(company.ownerEmail, company.temporaryPassword);
  otherOwner = await signIn(otherCompany.ownerEmail, otherCompany.temporaryPassword);

  const db = adminDb();
  const seed = async (companyId: string, id: string) => {
    await db.doc(`companies/${companyId}/distributors/${id}`).set({ name: id, active: true });
  };
  const vehicle = (id: string, distributorId: string) =>
    db.doc(`companies/${company.companyId}/vehicles/${id}`).set({
      distributorId,
      locationType: 'vehicle',
      locationId: id,
      active: true,
    });
  await Promise.all([
    seed(company.companyId, 'dist-1'),
    seed(company.companyId, 'dist-2'),
    seed(otherCompany.companyId, 'dist-1'),
    vehicle('veh-1', 'dist-1'),
    vehicle('veh-1b', 'dist-1'),
    vehicle('veh-2', 'dist-2'),
  ]);

  const dist1 = await create(owner, {
    email: email('team-dist-1'),
    role: 'distributor',
    distributorId: 'dist-1',
  });
  const dist2 = await create(owner, {
    email: email('team-dist-2'),
    role: 'distributor',
    distributorId: 'dist-2',
  });
  distributor1 = await signIn(dist1.email, dist1.temporaryPassword);
  distributor2 = await signIn(dist2.email, dist2.temporaryPassword);
});

describe('creating a rep', () => {
  it('signs in with {repCode}@{companyId}.rep.local and stores the code and cash limit', async () => {
    const repCode = code();
    const { rep, token } = await repSession(owner, { repCode, dailyCashLimit: 2_500_000 });
    expect(rep.repCode).toBe(repCode);
    expect(rep.email).toBe(`${repCode.toLowerCase()}@${company.companyId.toLowerCase()}.rep.local`);
    expect(token).toBeTruthy();

    const doc = await userDoc(company.companyId, rep.uid);
    expect(doc.data()).toMatchObject({
      role: 'rep',
      repCode,
      dailyCashLimit: 2_500_000,
      distributorId: 'dist-1',
      active: true,
    });
    const reservation = await adminDb()
      .doc(`companies/${company.companyId}/repCodes/${repCode}`)
      .get();
    expect(reservation.get('uid')).toBe(rep.uid);
  });

  it('keeps rep codes unique in the company, whatever the case or distributor', async () => {
    const repCode = code();
    await create(owner, { role: 'rep', repCode, distributorId: 'dist-1' });
    await rejects(
      create(owner, { role: 'rep', repCode: repCode.toLowerCase(), distributorId: 'dist-2' }),
      'ALREADY_EXISTS',
    );
    // A distributor cannot take a code its sibling distributor uses either.
    await rejects(create(distributor2, { role: 'rep', repCode }), 'ALREADY_EXISTS');
    // Another company is a separate namespace.
    await expect(
      create(otherOwner, { role: 'rep', repCode, distributorId: 'dist-1' }),
    ).resolves.toMatchObject({ repCode });
  });

  it('lets only one of many simultaneous requests have the code', async () => {
    const repCode = code();
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () =>
        create(owner, { role: 'rep', repCode, distributorId: 'dist-1' }),
      ),
    );
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  });

  it('makes a four digit code and a six digit password when no code is given', async () => {
    const first = await create(owner, { role: 'rep', distributorId: 'dist-1' });
    const second = await create(owner, { role: 'rep', distributorId: 'dist-1' });
    expect(first.repCode).toMatch(/^[1-9]\d{3}$/);
    expect(second.repCode).not.toBe(first.repCode);
    expect(first.temporaryPassword).toMatch(/^\d{6}$/);
    await expect(signIn(first.email, first.temporaryPassword)).resolves.toBeTruthy();
  });

  it('refuses bad rep codes', async () => {
    for (const bad of ['AB', 'ABCDE', 'A B', 'a-b']) {
      await rejects(
        create(owner, { role: 'rep', repCode: bad, distributorId: 'dist-1' }),
        'INVALID_ARGUMENT',
      );
    }
  });

  it('does not keep the code when the distributor is unknown', async () => {
    const repCode = code();
    await rejects(
      create(owner, { role: 'rep', repCode, distributorId: 'missing-distributor' }),
      'INVALID_ARGUMENT',
    );
    await expect(
      create(owner, { role: 'rep', repCode, distributorId: 'dist-1' }),
    ).resolves.toMatchObject({ repCode });
  });
});

describe('updateUser', () => {
  it('changes the profile of a rep', async () => {
    const { rep } = await repSession(owner, {});
    await call(
      'updateUser',
      { uid: rep.uid, displayName: 'Renamed', phone: '0771234567', dailyCashLimit: 900_000 },
      owner,
    );
    expect((await userDoc(company.companyId, rep.uid)).data()).toMatchObject({
      displayName: 'Renamed',
      phone: '0771234567',
      dailyCashLimit: 900_000,
    });
    expect((await adminAuth().getUser(rep.uid)).displayName).toBe('Renamed');
  });

  it('changes a role, rewrites the claims and stamps claimsUpdatedAt', async () => {
    const manager = await create(owner, { email: email('role-change'), role: 'manager' });
    const before = await userDoc(company.companyId, manager.uid);
    await call('updateUser', { uid: manager.uid, role: 'store' }, owner);
    expect((await adminAuth().getUser(manager.uid)).customClaims).toEqual({
      companyId: company.companyId,
      role: 'store',
    });
    const after = await userDoc(company.companyId, manager.uid);
    expect(after.get('role')).toBe('store');
    expect(after.get('claimsUpdatedAt').toMillis()).toBeGreaterThanOrEqual(
      before.get('claimsUpdatedAt').toMillis(),
    );
  });

  it('never turns a user into a rep or a rep into something else', async () => {
    const store = await create(owner, { email: email('to-rep'), role: 'store' });
    await rejects(call('updateUser', { uid: store.uid, role: 'rep' }, owner), 'PERMISSION_DENIED');
    const { rep } = await repSession(owner, {});
    await rejects(call('updateUser', { uid: rep.uid, role: 'store' }, owner), 'PERMISSION_DENIED');
  });

  it('refuses managers changing roles to manager, and changing yourself or an owner', async () => {
    const manager = await create(owner, { email: email('mgr-edit'), role: 'manager' });
    const managerToken = await signIn(manager.email, manager.temporaryPassword);
    const store = await create(owner, { email: email('store-edit'), role: 'store' });
    await rejects(
      call('updateUser', { uid: store.uid, role: 'manager' }, managerToken),
      'PERMISSION_DENIED',
    );
    await rejects(
      call('updateUser', { uid: manager.uid, displayName: 'Me' }, managerToken),
      'PERMISSION_DENIED',
    );
    await rejects(
      call(
        'updateUser',
        { uid: (await adminAuth().getUserByEmail(company.ownerEmail)).uid, displayName: 'Owner X' },
        managerToken,
      ),
      'PERMISSION_DENIED',
    );
  });

  it('changes a rep code until the rep reserves invoice numbers, then locks it', async () => {
    const { rep, token } = await repSession(owner, {});
    const next = code();
    await expect(call('updateUser', { uid: rep.uid, repCode: next }, owner)).resolves.toMatchObject(
      {
        repCode: next,
      },
    );
    const newEmail = `${next.toLowerCase()}@${company.companyId.toLowerCase()}.rep.local`;
    expect((await adminAuth().getUser(rep.uid)).email).toBe(newEmail);
    expect((await userDoc(company.companyId, rep.uid)).get('repCode')).toBe(next);
    // Nothing was invoiced under the old code, so it is free again; the new one is taken.
    await rejects(
      create(owner, { role: 'rep', repCode: next, distributorId: 'dist-1' }),
      'ALREADY_EXISTS',
    );
    await expect(
      create(owner, { role: 'rep', repCode: rep.repCode, distributorId: 'dist-1' }),
    ).resolves.toMatchObject({ repCode: rep.repCode });

    await call('reserveInvoiceBlock', { deviceId: device('lock') }, token);
    await rejects(
      call('updateUser', { uid: rep.uid, repCode: code() }, owner),
      'FAILED_PRECONDITION',
    );
  });

  it('locks the code once the rep has an invoice', async () => {
    const { rep } = await repSession(owner, {});
    await adminDb()
      .doc(`companies/${company.companyId}/invoices/${randomUUID()}`)
      .set({ repId: rep.uid, distributorId: 'dist-1', invoiceSeq: 1 });
    await rejects(
      call('updateUser', { uid: rep.uid, repCode: code() }, owner),
      'FAILED_PRECONDITION',
    );
  });

  it('refuses a rep code that another rep already holds', async () => {
    const first = await create(owner, { role: 'rep', repCode: code(), distributorId: 'dist-1' });
    const { rep } = await repSession(owner, {});
    await rejects(
      call('updateUser', { uid: rep.uid, repCode: first.repCode }, owner),
      'ALREADY_EXISTS',
    );
  });

  it('keeps distributors to their own reps', async () => {
    const own = await create(distributor1, { role: 'rep', repCode: code() });
    const foreign = await create(owner, { role: 'rep', repCode: code(), distributorId: 'dist-2' });
    await call('updateUser', { uid: own.uid, displayName: 'Mine' }, distributor1);
    await rejects(
      call('updateUser', { uid: foreign.uid, displayName: 'Hijack' }, distributor1),
      'PERMISSION_DENIED',
    );
    await rejects(
      call('updateUser', { uid: own.uid, role: 'store' }, distributor1),
      'PERMISSION_DENIED',
    );
  });

  it('cannot reach users of another company', async () => {
    const { rep } = await repSession(owner, {});
    await rejects(
      call('updateUser', { uid: rep.uid, displayName: 'Hijack' }, otherOwner),
      'NOT_FOUND',
    );
  });
});

describe('vehicles and reps', () => {
  it('assigning through updateUser marks the vehicle as the rep’s and sets the claim', async () => {
    const { rep } = await repSession(owner, {});
    await call('updateUser', { uid: rep.uid, vehicleId: 'veh-1' }, owner);
    expect((await adminAuth().getUser(rep.uid)).customClaims).toMatchObject({ vehicleId: 'veh-1' });
    const vehicle = await adminDb().doc(`companies/${company.companyId}/vehicles/veh-1`).get();
    expect(vehicle.get('repId')).toBe(rep.uid);

    // Moving to another vehicle releases the first one.
    await call('updateUser', { uid: rep.uid, vehicleId: 'veh-1b' }, owner);
    const released = await adminDb().doc(`companies/${company.companyId}/vehicles/veh-1`).get();
    expect(released.get('repId')).toBeNull();
    expect((await adminAuth().getUser(rep.uid)).customClaims).toMatchObject({
      vehicleId: 'veh-1b',
    });

    await call('updateUser', { uid: rep.uid, vehicleId: null }, owner);
    expect((await adminAuth().getUser(rep.uid)).customClaims?.vehicleId).toBeUndefined();
  });

  it('refuses a vehicle that belongs to another rep or another distributor', async () => {
    const { rep: first } = await repSession(owner, {});
    const { rep: second } = await repSession(owner, {});
    await call('assignVehicle', { vehicleId: 'veh-1', repId: first.uid }, owner);
    await rejects(
      call('updateUser', { uid: second.uid, vehicleId: 'veh-1' }, owner),
      'FAILED_PRECONDITION',
    );
    await rejects(
      call('updateUser', { uid: second.uid, vehicleId: 'veh-2' }, owner),
      'INVALID_ARGUMENT',
    );
    await call('assignVehicle', { vehicleId: 'veh-1', repId: null }, owner);
    await call('updateUser', { uid: second.uid, vehicleId: 'veh-1' }, owner);
  });

  it('assignVehicle moves, unassigns and respects distributor scope', async () => {
    const { rep } = await repSession(owner, {});
    await call('assignVehicle', { vehicleId: 'veh-1b', repId: rep.uid }, distributor1);
    expect((await userDoc(company.companyId, rep.uid)).get('vehicleId')).toBe('veh-1b');

    await rejects(
      call('assignVehicle', { vehicleId: 'veh-2', repId: rep.uid }, distributor1),
      'PERMISSION_DENIED',
    );
    await call('assignVehicle', { vehicleId: 'veh-1b', repId: null }, distributor1);
    expect((await userDoc(company.companyId, rep.uid)).get('vehicleId')).toBeNull();
    const vehicle = await adminDb().doc(`companies/${company.companyId}/vehicles/veh-1b`).get();
    expect(vehicle.get('repId')).toBeNull();
  });
});

describe('usernames', () => {
  const address = (name: string) => `${name}@login.distroman.local`;

  it('signs in by username with an eight character password, unique across companies', async () => {
    const name = `kamal.${run}`;
    const staff = await create(owner, { role: 'store', username: name });
    expect(staff.email).toBe(address(name));
    expect(staff.temporaryPassword).toMatch(/^[a-z2-9]{8}$/);
    await expect(signIn(address(name), staff.temporaryPassword)).resolves.toBeTruthy();
    await rejects(create(otherOwner, { role: 'store', username: name }), 'ALREADY_EXISTS');
  });

  it('replaces the sign-in name, but never for a rep', async () => {
    const staff = await create(owner, { role: 'store', email: email('to-username') });
    const name = `sunil.${run}`;
    await call('updateUser', { uid: staff.uid, username: name }, owner);
    await expect(signIn(address(name), staff.temporaryPassword)).resolves.toBeTruthy();
    await expect(signIn(staff.email, staff.temporaryPassword)).rejects.toThrow();
    expect((await userDoc(company.companyId, staff.uid)).get('email')).toBe(address(name));

    const { rep } = await repSession(owner, {});
    await rejects(
      call('updateUser', { uid: rep.uid, username: `rep.${run}` }, owner),
      'INVALID_ARGUMENT',
    );
  });

  it('refuses both, neither, a bad username and a reserved email', async () => {
    for (const data of [
      {},
      { username: 'abc', email: email('both') },
      { username: '1abc' },
      { email: address('squat') },
    ]) {
      await rejects(create(owner, { role: 'store', ...data }), 'INVALID_ARGUMENT');
    }
  });
});

describe('access profiles', () => {
  it('lets only the owner make them, applies them to claims and enforces them', async () => {
    const manager = await create(owner, { role: 'manager', email: email('limited') });
    const profile = await call<{ id: string }>(
      'saveAccessProfile',
      { name: 'No reps', off: ['reps'] },
      owner,
    );
    let token = await signIn(manager.email, manager.temporaryPassword);
    await rejects(call('saveAccessProfile', { name: 'Mine', off: [] }, token), 'PERMISSION_DENIED');
    await rejects(
      call('setUserAccess', { uid: manager.uid, profileId: null }, token),
      'PERMISSION_DENIED',
    );

    await call('setUserAccess', { uid: manager.uid, profileId: profile.id }, owner);
    const claims = (await adminAuth().getUser(manager.uid)).customClaims;
    expect(claims?.off).toEqual(['reps']);
    token = await signIn(manager.email, manager.temporaryPassword);
    await rejects(create(token, { role: 'rep', distributorId: 'dist-1' }), 'PERMISSION_DENIED');
    await rejects(create(token, { role: 'store', email: email('sneaky') }), 'PERMISSION_DENIED');
    await rejects(call('deleteAccessProfile', { id: profile.id }, owner), 'FAILED_PRECONDITION');

    await call('saveAccessProfile', { id: profile.id, name: 'All', off: [] }, owner);
    expect((await adminAuth().getUser(manager.uid)).customClaims?.off).toBeUndefined();
    await call('setUserAccess', { uid: manager.uid, profileId: null }, owner);
    await call('deleteAccessProfile', { id: profile.id }, owner);
  });
});

describe('resetUserPassword', () => {
  it('returns a new temporary password once and ends the old one', async () => {
    const { rep } = await repSession(owner, {});
    const result = await call<{ uid: string; temporaryPassword: string }>(
      'resetUserPassword',
      { uid: rep.uid },
      owner,
    );
    expect(result.temporaryPassword).not.toBe(rep.temporaryPassword);
    await expect(signIn(rep.email, rep.temporaryPassword)).rejects.toThrow();
    await expect(signIn(rep.email, result.temporaryPassword)).resolves.toBeTruthy();
    expect((await userDoc(company.companyId, rep.uid)).get('mustChangePassword')).toBe(true);
  });

  it('is limited to people the caller may manage', async () => {
    const own = await create(distributor1, { role: 'rep', repCode: code() });
    const foreign = await create(owner, { role: 'rep', repCode: code(), distributorId: 'dist-2' });
    await expect(call('resetUserPassword', { uid: own.uid }, distributor1)).resolves.toBeTruthy();
    await rejects(
      call('resetUserPassword', { uid: foreign.uid }, distributor1),
      'PERMISSION_DENIED',
    );
    await rejects(
      call(
        'resetUserPassword',
        { uid: (await adminAuth().getUserByEmail(company.ownerEmail)).uid },
        owner,
      ),
      'PERMISSION_DENIED',
    );
    await rejects(call('resetUserPassword', { uid: own.uid }, otherOwner), 'NOT_FOUND');
  });
});

describe('listUserSignIns', () => {
  it('gives a distributor only its own distributor’s users', async () => {
    const own = await create(distributor1, { role: 'rep', repCode: code() });
    const foreign = await create(owner, { role: 'rep', repCode: code(), distributorId: 'dist-2' });
    const seen = await call<{ signIns: Record<string, string | null> }>(
      'listUserSignIns',
      {},
      distributor1,
    );
    expect(Object.keys(seen.signIns)).toContain(own.uid);
    expect(Object.keys(seen.signIns)).not.toContain(foreign.uid);

    const all = await call<{ signIns: Record<string, string | null> }>(
      'listUserSignIns',
      {},
      owner,
    );
    expect(Object.keys(all.signIns)).toEqual(expect.arrayContaining([own.uid, foreign.uid]));
  });

  it('reports a sign-in time once the user has signed in', async () => {
    const rep = await create(owner, { role: 'rep', repCode: code(), distributorId: 'dist-1' });
    // Auth keeps whole seconds; wait so the sign-in is clearly after the account was made.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await signIn(rep.email, rep.temporaryPassword);
    const result = await call<{ signIns: Record<string, string | null> }>(
      'listUserSignIns',
      {},
      owner,
    );
    expect(typeof result.signIns[rep.uid]).toBe('string');
    const never = await create(owner, { role: 'rep', repCode: code(), distributorId: 'dist-1' });
    const again = await call<{ signIns: Record<string, string | null> }>(
      'listUserSignIns',
      {},
      owner,
    );
    expect(again.signIns[never.uid]).toBeNull();
  });
});

describe('reserveInvoiceBlock', () => {
  it('gives the calling rep consecutive blocks of 300', async () => {
    const { token } = await repSession(owner, {});
    expect(await call<Range>('reserveInvoiceBlock', { deviceId: device('one') }, token)).toEqual({
      start: 1,
      end: 300,
    });
    expect(await call<Range>('reserveInvoiceBlock', { deviceId: device('two') }, token)).toEqual({
      start: 301,
      end: 600,
    });
  });

  it('never overlaps across simultaneous calls from several devices', async () => {
    const { rep, token } = await repSession(owner, {});
    const ranges = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        call<Range>('reserveInvoiceBlock', { deviceId: device(`par-${index % 3}`) }, token),
      ),
    );
    const starts = ranges.map((range) => range.start).sort((a, b) => a - b);
    expect(starts).toEqual(Array.from({ length: 10 }, (_, index) => index * 300 + 1));
    const blocks = await adminDb()
      .collection(`companies/${company.companyId}/repCounters/${rep.uid}/blocks`)
      .get();
    expect(blocks.size).toBe(10);
  });

  it('is for reps only', async () => {
    await rejects(
      call('reserveInvoiceBlock', { deviceId: device('x') }, owner),
      'PERMISSION_DENIED',
    );
    await rejects(
      call('reserveInvoiceBlock', { deviceId: device('x') }, distributor1),
      'PERMISSION_DENIED',
    );
    await rejects(
      callCallable('reserveInvoiceBlock', { deviceId: device('x') }),
      'UNAUTHENTICATED',
    );
  });

  it('rejects an invalid device id', async () => {
    const { token } = await repSession(owner, {});
    await rejects(call('reserveInvoiceBlock', { deviceId: 'x' }, token), 'INVALID_ARGUMENT');
    await rejects(call('reserveInvoiceBlock', {}, token), 'INVALID_ARGUMENT');
  });

  it('rejects an inactive rep', async () => {
    const { rep, token } = await repSession(owner, {});
    await call('setUserActive', { uid: rep.uid, active: false }, owner);
    await rejects(
      call('reserveInvoiceBlock', { deviceId: device('off') }, token),
      'PERMISSION_DENIED',
    );
  });

  it('refuses a revoked device, and serves the same rep’s other devices', async () => {
    const { rep, token } = await repSession(owner, {});
    await call('reserveInvoiceBlock', { deviceId: device('lost') }, token);
    await call('revokeRepDevice', { repId: rep.uid, deviceId: device('lost') }, owner);
    await rejects(
      call('reserveInvoiceBlock', { deviceId: device('lost') }, token),
      'PERMISSION_DENIED',
    );
    expect(await call<Range>('reserveInvoiceBlock', { deviceId: device('new') }, token)).toEqual({
      start: 301,
      end: 600,
    });
    await call(
      'revokeRepDevice',
      { repId: rep.uid, deviceId: device('lost'), revoked: false },
      owner,
    );
    await expect(
      call('reserveInvoiceBlock', { deviceId: device('lost') }, token),
    ).resolves.toMatchObject({ start: 601 });
  });
});

describe('voiding blocks and revoking devices', () => {
  it('voids a block, counting the invoices already inside it', async () => {
    const { rep, token } = await repSession(owner, {});
    await call('reserveInvoiceBlock', { deviceId: device('void') }, token);
    for (const invoiceSeq of [1, 2, 3]) {
      await adminDb()
        .doc(`companies/${company.companyId}/invoices/${randomUUID()}`)
        .set({ repId: rep.uid, distributorId: 'dist-1', invoiceSeq });
    }
    const blocks = await adminDb()
      .collection(`companies/${company.companyId}/repCounters/${rep.uid}/blocks`)
      .get();
    const blockId = blocks.docs[0]?.id as string;

    const result = await call<{ used: number; voided: number }>(
      'voidInvoiceBlock',
      { repId: rep.uid, blockId },
      owner,
    );
    expect(result).toMatchObject({ used: 3, voided: 297 });
    const block = await adminDb()
      .doc(`companies/${company.companyId}/repCounters/${rep.uid}/blocks/${blockId}`)
      .get();
    expect(block.data()).toMatchObject({ status: 'void', usedAtVoid: 3, voidedCount: 297 });

    await rejects(
      call('voidInvoiceBlock', { repId: rep.uid, blockId }, owner),
      'FAILED_PRECONDITION',
    );
    // The next block still continues after the voided one: numbers are never reused.
    expect(await call<Range>('reserveInvoiceBlock', { deviceId: device('void2') }, token)).toEqual({
      start: 301,
      end: 600,
    });
  });

  it('is scoped to the distributor and the company', async () => {
    const { rep, token } = await repSession(owner, {});
    await call('reserveInvoiceBlock', { deviceId: device('scope') }, token);
    const blocks = await adminDb()
      .collection(`companies/${company.companyId}/repCounters/${rep.uid}/blocks`)
      .get();
    const blockId = blocks.docs[0]?.id as string;

    await rejects(
      call('voidInvoiceBlock', { repId: rep.uid, blockId }, distributor2),
      'PERMISSION_DENIED',
    );
    await rejects(
      call('revokeRepDevice', { repId: rep.uid, deviceId: device('scope') }, distributor2),
      'PERMISSION_DENIED',
    );
    await rejects(call('voidInvoiceBlock', { repId: rep.uid, blockId }, otherOwner), 'NOT_FOUND');
    await rejects(
      call('revokeRepDevice', { repId: rep.uid, deviceId: device('scope') }, otherOwner),
      'NOT_FOUND',
    );
    await expect(
      call('voidInvoiceBlock', { repId: rep.uid, blockId }, distributor1),
    ).resolves.toMatchObject({ voided: 300 });
  });

  it('is not available to reps', async () => {
    const { rep, token } = await repSession(owner, {});
    await rejects(
      call('revokeRepDevice', { repId: rep.uid, deviceId: device('self') }, token),
      'PERMISSION_DENIED',
    );
  });
});
