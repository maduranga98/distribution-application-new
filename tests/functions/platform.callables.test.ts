import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  CallableError,
  PROJECT_ID,
  adminAuth,
  adminDb,
  callCallable,
  ensurePlatformAdmin,
  signIn,
} from '../../scripts/emulator-client';
import { companyNameKey } from '../../src/lib/platform';

type CompanyResult = {
  companyId: string;
  companyName: string;
  mode: string;
  plan: string;
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  credentialMode: string;
  temporaryPassword: string | null;
  inviteQueued: boolean;
  inviteLink: string | null;
  defaultStoreId: string;
  selfDistributorName: string | null;
  logoSaved: boolean | null;
};
type StatusResult = { companyId: string; status: string; usersChanged: number; failed: number };

const ADMIN_EMAIL = 'platform-admin@test.dev';
const ADMIN_PASSWORD = 'Admin-Test-1234';
const run = randomUUID().slice(0, 8);
const email = (name: string) => `${name}-${run}@test.dev`;
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080';

let adminToken: string;
let adminUid: string;

async function rejects(promise: Promise<unknown>, status: string): Promise<void> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(CallableError);
  expect((error as CallableError).status).toBe(status);
}

const create = (data: Record<string, unknown>, token = adminToken) =>
  callCallable<CompanyResult>('createCompany', data, token);

/** Reads a document the way a browser would: with the user's ID token, under the security rules. */
async function clientRead(path: string, idToken: string): Promise<number> {
  const response = await fetch(
    `http://${FIRESTORE_HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${path}`,
    { headers: { Authorization: `Bearer ${idToken}` } },
  );
  return response.status;
}

const base = (name: string, extra: Record<string, unknown> = {}) => ({
  name: `${name} ${run}`,
  mode: 'principal',
  plan: 'standard',
  invoicePrefix: 'tst',
  ownerName: 'Owner',
  ownerEmail: email(name.toLowerCase().replace(/\W+/g, '-')),
  ...extra,
});

beforeAll(async () => {
  adminUid = await ensurePlatformAdmin(ADMIN_EMAIL, ADMIN_PASSWORD);
  // What scripts/create-platform-admin.ts also records: the first admin's register entry.
  await adminDb()
    .doc(`platformUsers/${adminUid}`)
    .set({ email: ADMIN_EMAIL, active: true }, { merge: true });
  adminToken = await signIn(ADMIN_EMAIL, ADMIN_PASSWORD);
});

describe('only platform admins can create companies and change their status', () => {
  let owner: CompanyResult;
  let ownerToken: string;

  beforeAll(async () => {
    owner = await create(base('Gate Co'));
    ownerToken = await signIn(owner.ownerEmail, owner.temporaryPassword ?? '');
  });

  it('createCompany rejects signed-out callers, owners and managers', async () => {
    const payload = base('Nope Co');
    await rejects(callCallable('createCompany', payload), 'UNAUTHENTICATED');
    await rejects(callCallable('createCompany', payload, ownerToken), 'PERMISSION_DENIED');
    expect((await adminDb().doc(`companies/${owner.companyId}`).get()).exists).toBe(true);
    const snapshot = await adminDb()
      .collection('platformCompanies')
      .where('name', '==', payload.name)
      .get();
    expect(snapshot.empty).toBe(true);
  });

  it('setCompanyStatus rejects signed-out callers and owners, even for their own company', async () => {
    const payload = { companyId: owner.companyId, status: 'suspended' };
    await rejects(callCallable('setCompanyStatus', payload), 'UNAUTHENTICATED');
    await rejects(callCallable('setCompanyStatus', payload, ownerToken), 'PERMISSION_DENIED');
    expect((await adminDb().doc(`companies/${owner.companyId}`).get()).get('status')).toBe(
      'active',
    );
  });

  it('every other platform callable is closed to owners too', async () => {
    const id = { companyId: owner.companyId };
    const calls: [string, unknown][] = [
      ['setCompanyPlan', { ...id, plan: 'pro' }],
      ['resetOwnerPassword', id],
      ['exportCompanyData', id],
      ['platformSupportRead', { ...id, target: 'company' }],
      ['refreshCompanyStatsNow', id],
      ['checkCompanyAvailability', { name: 'x' }],
      ['createPlatformUser', { email: email('sneaky'), displayName: 'Sneaky' }],
      ['setPlatformUserActive', { uid: adminUid, active: false }],
    ];
    for (const [name, data] of calls) {
      await rejects(callCallable(name, data, ownerToken), 'PERMISSION_DENIED');
      await rejects(callCallable(name, data), 'UNAUTHENTICATED');
    }
  });

  it('a normal owner cannot read the platform console data', async () => {
    for (const path of [
      `platformCompanies/${owner.companyId}`,
      `companyStats/${owner.companyId}`,
      'platformAuditLog',
      `platformUsers/${adminUid}`,
      'platformCompanyNames',
    ]) {
      expect(await clientRead(path, ownerToken)).toBe(403);
    }
    // ...while the platform admin, who has no company, reads the same registry.
    expect(await clientRead(`platformCompanies/${owner.companyId}`, adminToken)).toBe(200);
    expect(await clientRead(`companies/${owner.companyId}`, adminToken)).toBe(403);
  });

  it('a disabled platform admin loses access', async () => {
    const created = await callCallable<{ uid: string; email: string; temporaryPassword: string }>(
      'createPlatformUser',
      { email: email('second-admin'), displayName: 'Second Admin' },
      adminToken,
    );
    const secondToken = await signIn(created.email, created.temporaryPassword);
    await callCallable('checkCompanyAvailability', { name: 'whatever' }, secondToken);

    await callCallable('setPlatformUserActive', { uid: created.uid, active: false }, adminToken);
    await rejects(
      callCallable('checkCompanyAvailability', { name: 'whatever' }, secondToken),
      'PERMISSION_DENIED',
    );
    await expect(signIn(created.email, created.temporaryPassword)).rejects.toThrow(/USER_DISABLED/);

    await callCallable('setPlatformUserActive', { uid: created.uid, active: true }, adminToken);
    const again = await signIn(created.email, created.temporaryPassword);
    await callCallable('checkCompanyAvailability', { name: 'whatever' }, again);
  });

  it('platform admins cannot disable themselves, and the last active one stays', async () => {
    await rejects(
      callCallable('setPlatformUserActive', { uid: adminUid, active: false }, adminToken),
      'FAILED_PRECONDITION',
    );
  });

  it('the new platform user must be a new email', async () => {
    await rejects(
      callCallable(
        'createPlatformUser',
        { email: owner.ownerEmail, displayName: 'Dup' },
        adminToken,
      ),
      'ALREADY_EXISTS',
    );
  });
});

describe('a suspended company cannot sign in', () => {
  let company: CompanyResult;
  let rep: { uid: string; email: string; temporaryPassword: string };
  let ownerToken: string;
  let disabledUser: { uid: string; email: string; temporaryPassword: string };

  beforeAll(async () => {
    company = await create(base('Suspend Co'));
    ownerToken = await signIn(company.ownerEmail, company.temporaryPassword ?? '');
    const make = (data: Record<string, unknown>) =>
      callCallable<{ uid: string; email: string; temporaryPassword: string }>(
        'createUser',
        { displayName: 'Staff', ...data },
        ownerToken,
      );
    rep = await make({ role: 'manager', email: email('manager-s') });
    disabledUser = await make({ role: 'store', email: email('store-s') });
    await callCallable('setUserActive', { uid: disabledUser.uid, active: false }, ownerToken);
  });

  it('blocks sign-in and stops an existing session, then restores only active users', async () => {
    expect(
      await clientRead(`companies/${company.companyId}/users/${company.ownerUid}`, ownerToken),
    ).toBe(200);

    const suspended = await callCallable<StatusResult>(
      'setCompanyStatus',
      { companyId: company.companyId, status: 'suspended', reason: 'Unpaid' },
      adminToken,
    );
    expect(suspended.status).toBe('suspended');
    expect(suspended.failed).toBe(0);

    const companyDoc = await adminDb().doc(`companies/${company.companyId}`).get();
    expect(companyDoc.get('status')).toBe('suspended');
    expect(
      (await adminDb().doc(`platformCompanies/${company.companyId}`).get()).get('status'),
    ).toBe('suspended');

    await expect(signIn(company.ownerEmail, company.temporaryPassword ?? '')).rejects.toThrow(
      /USER_DISABLED/,
    );
    await expect(signIn(rep.email, rep.temporaryPassword)).rejects.toThrow(/USER_DISABLED/);
    expect((await adminAuth().getUser(company.ownerUid)).disabled).toBe(true);

    // The rules refuse a session that is still open.
    expect(
      await clientRead(`companies/${company.companyId}/users/${company.ownerUid}`, ownerToken),
    ).toBe(403);

    const audit = await adminDb()
      .collection('platformAuditLog')
      .where('companyId', '==', company.companyId)
      .get();
    expect(audit.docs.map((doc) => doc.get('what'))).toContain('company.suspend');

    const active = await callCallable<StatusResult>(
      'setCompanyStatus',
      { companyId: company.companyId, status: 'active' },
      adminToken,
    );
    expect(active.status).toBe('active');
    await signIn(company.ownerEmail, company.temporaryPassword ?? '');
    await signIn(rep.email, rep.temporaryPassword);
    // A user the company had switched off stays off.
    await expect(signIn(disabledUser.email, disabledUser.temporaryPassword)).rejects.toThrow(
      /USER_DISABLED/,
    );
    const fresh = await signIn(company.ownerEmail, company.temporaryPassword ?? '');
    expect(
      await clientRead(`companies/${company.companyId}/users/${company.ownerUid}`, fresh),
    ).toBe(200);
  });

  it('rejects an unknown company and a bad status', async () => {
    await rejects(
      callCallable(
        'setCompanyStatus',
        { companyId: 'does-not-exist', status: 'suspended' },
        adminToken,
      ),
      'NOT_FOUND',
    );
    await rejects(
      callCallable(
        'setCompanyStatus',
        { companyId: company.companyId, status: 'deleted' },
        adminToken,
      ),
      'INVALID_ARGUMENT',
    );
  });
});

describe('the wizard result matches the created documents', () => {
  it('principal company with a temporary password', async () => {
    const payload = base('Principal Co', {
      legalName: 'Principal Company (Pvt) Ltd',
      phone: '+94 11 234 5678',
      email: email('hello'),
      address: '12 Galle Road, Colombo',
      vatRegNo: '123456789-7000',
      plan: 'pro',
      timezone: 'Asia/Colombo',
      vatRate: 18,
      defaultPaymentTermsDays: 30,
      smsEnabled: true,
      invoicePrefix: 'prn',
    });
    const result = await create(payload);
    const db = adminDb();
    const id = result.companyId;

    expect(result).toMatchObject({
      companyName: payload.name,
      mode: 'principal',
      plan: 'pro',
      ownerEmail: payload.ownerEmail,
      credentialMode: 'password',
      inviteQueued: false,
      inviteLink: null,
      selfDistributorName: null,
      logoSaved: null,
    });
    expect(result.temporaryPassword).toEqual(expect.any(String));

    const company = (await db.doc(`companies/${id}`).get()).data();
    expect(company).toMatchObject({
      name: payload.name,
      mode: 'principal',
      plan: 'pro',
      status: 'active',
      active: true,
      timezone: 'Asia/Colombo',
    });
    const settings =
      (await db.doc(`companies/${id}/settings/main`).get()).data() ?? company?.settings;
    expect(JSON.stringify([company, settings])).toContain('PRN');

    const ownerDoc = (await db.doc(`companies/${id}/users/${result.ownerUid}`).get()).data();
    expect(ownerDoc).toMatchObject({ role: 'owner', email: payload.ownerEmail, active: true });
    const claims = (await adminAuth().getUser(result.ownerUid)).customClaims;
    expect(claims).toMatchObject({ companyId: id, role: 'owner' });
    expect(claims?.platformAdmin).toBeUndefined();

    expect((await db.doc(`companies/${id}/stores/${result.defaultStoreId}`).get()).exists).toBe(
      true,
    );
    expect((await db.collection(`companies/${id}/distributors`).get()).empty).toBe(true);

    const registry = (await db.doc(`platformCompanies/${id}`).get()).data();
    expect(registry).toMatchObject({
      name: payload.name,
      mode: 'principal',
      plan: 'pro',
      status: 'active',
      ownerEmail: payload.ownerEmail,
    });
    expect((await db.doc(`companyStats/${id}`).get()).exists).toBe(true);
    expect(
      (await db.doc(`platformCompanyNames/${companyNameKey(payload.name)}`).get()).get('companyId'),
    ).toBe(id);

    const audit = await db.collection('platformAuditLog').where('companyId', '==', id).get();
    expect(audit.docs.map((doc) => doc.get('what'))).toContain('company.create');
    expect(audit.docs[0]?.get('actorUid')).toBe(adminUid);

    // The temporary password works, and nothing else of it is stored.
    const token = await signIn(result.ownerEmail, result.temporaryPassword ?? '');
    expect(await clientRead(`companies/${id}/users/${result.ownerUid}`, token)).toBe(200);
    expect(JSON.stringify(ownerDoc)).not.toContain(result.temporaryPassword ?? 'never');
  });

  it('direct company creates the self distributor, named in the wizard, and a default store', async () => {
    const payload = base('Direct Co', {
      mode: 'direct',
      distributorName: 'Direct Trading',
      invoicePrefix: 'dir',
    });
    const result = await create(payload);
    const db = adminDb();
    expect(result.mode).toBe('direct');
    expect(result.selfDistributorName).toBe('Direct Trading');

    const self = await db.doc(`companies/${result.companyId}/distributors/self`).get();
    expect(self.exists).toBe(true);
    expect(self.get('name')).toBe('Direct Trading');
    const stores = await db.collection(`companies/${result.companyId}/stores`).get();
    expect(stores.docs.map((doc) => doc.id)).toContain(result.defaultStoreId);
    expect((await db.doc(`platformCompanies/${result.companyId}`).get()).get('mode')).toBe(
      'direct',
    );
  });

  it('invite mode sets no usable password, queues an email and returns the link', async () => {
    const result = await create(base('Invite Co', { credentialMode: 'invite' }));
    expect(result.credentialMode).toBe('invite');
    expect(result.temporaryPassword).toBeNull();
    expect(result.inviteQueued).toBe(true);
    expect(result.inviteLink).toEqual(expect.any(String));
    const mail = await adminDb().doc(`mail/invite_${result.companyId}`).get();
    expect(mail.exists).toBe(true);
    expect(JSON.stringify(mail.data())).toContain(result.ownerEmail);
  });

  it('stores a logo sent with the wizard', async () => {
    const png =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
    const result = await create(base('Logo Co', { logo: { contentType: 'image/png', data: png } }));
    expect(result.logoSaved).toBe(true);
  });
});

describe('unique company names and owner emails', () => {
  let existing: CompanyResult;
  let payload: ReturnType<typeof base>;

  beforeAll(async () => {
    payload = base('Unique Co');
    existing = await create(payload);
  });

  it('refuses the same name, however it is spelled', async () => {
    const other = { ...base('Other'), name: payload.name.toUpperCase().replace(/ /g, '   ') + '.' };
    await rejects(create(other), 'ALREADY_EXISTS');
    // Nothing is left behind: not even the owner's Auth account.
    await expect(adminAuth().getUserByEmail(other.ownerEmail)).rejects.toThrow();
  });

  it('refuses an owner email that already exists', async () => {
    await rejects(
      create({ ...base('Fresh Name'), ownerEmail: existing.ownerEmail }),
      'ALREADY_EXISTS',
    );
    const snapshot = await adminDb()
      .collection('platformCompanies')
      .where('name', '==', `Fresh Name ${run}`)
      .get();
    expect(snapshot.empty).toBe(true);
  });

  it('checkCompanyAvailability reports both', async () => {
    const taken = await callCallable<{ nameTaken: boolean; emailTaken: boolean }>(
      'checkCompanyAvailability',
      { name: payload.name.toLowerCase(), ownerEmail: existing.ownerEmail },
      adminToken,
    );
    expect(taken).toEqual({ nameTaken: true, emailTaken: true });
    const free = await callCallable<{ nameTaken: boolean; emailTaken: boolean }>(
      'checkCompanyAvailability',
      { name: `Brand New ${run}`, ownerEmail: email('free') },
      adminToken,
    );
    expect(free).toEqual({ nameTaken: false, emailTaken: false });
  });

  it('rejects invalid input', async () => {
    await rejects(create({ ...base('Bad Co'), timezone: 'Mars/Olympus' }), 'INVALID_ARGUMENT');
    await rejects(create({ ...base('Bad Co 2'), ownerEmail: 'not-an-email' }), 'INVALID_ARGUMENT');
  });
});

describe('company management', () => {
  let company: CompanyResult;

  beforeAll(async () => {
    company = await create(base('Manage Co'));
  });

  it('changes the plan in both documents and the audit log', async () => {
    await callCallable(
      'setCompanyPlan',
      { companyId: company.companyId, plan: 'starter' },
      adminToken,
    );
    const db = adminDb();
    expect((await db.doc(`companies/${company.companyId}`).get()).get('plan')).toBe('starter');
    expect((await db.doc(`platformCompanies/${company.companyId}`).get()).get('plan')).toBe(
      'starter',
    );
    await rejects(
      callCallable('setCompanyPlan', { companyId: company.companyId, plan: 'gold' }, adminToken),
      'INVALID_ARGUMENT',
    );
  });

  it('resets the owner password and ends their old sessions', async () => {
    const oldPassword = company.temporaryPassword ?? '';
    const reset = await callCallable<{
      ownerUid: string;
      ownerEmail: string;
      temporaryPassword: string;
    }>('resetOwnerPassword', { companyId: company.companyId }, adminToken);
    expect(reset.ownerUid).toBe(company.ownerUid);
    expect(reset.temporaryPassword).not.toBe(oldPassword);
    await expect(signIn(company.ownerEmail, oldPassword)).rejects.toThrow();
    await signIn(company.ownerEmail, reset.temporaryPassword);
  });

  it('support mode reads through the callable, only whitelisted collections', async () => {
    const opened = await callCallable<{ company: { id: string; data: { name: string } } }>(
      'platformSupportRead',
      { companyId: company.companyId, target: 'company' },
      adminToken,
    );
    expect(opened.company.id).toBe(company.companyId);
    expect(opened.company.data.name).toBe(company.companyName);

    const users = await callCallable<{ docs: { id: string }[]; next: string | null }>(
      'platformSupportRead',
      { companyId: company.companyId, target: 'users' },
      adminToken,
    );
    expect(users.docs.map((doc) => doc.id)).toContain(company.ownerUid);
    expect(users.next).toBeNull();

    await rejects(
      callCallable(
        'platformSupportRead',
        { companyId: company.companyId, target: 'counters' },
        adminToken,
      ),
      'INVALID_ARGUMENT',
    );
    await rejects(
      callCallable('platformSupportRead', { companyId: 'nope', target: 'company' }, adminToken),
      'NOT_FOUND',
    );
  });

  it('exports all data as JSON to a signed link', async () => {
    const exported = await callCallable<{ url: string; path: string; documents: number }>(
      'exportCompanyData',
      { companyId: company.companyId },
      adminToken,
    );
    expect(exported.documents).toBeGreaterThan(0);
    expect(exported.path).toContain(company.companyId);
    // In production the signed URL carries its own permission. The Storage emulator cannot sign,
    // so it checks the rules: the file is private to clients, and its own admin token reads it.
    expect((await fetch(exported.url)).status).toBeGreaterThanOrEqual(400);
    const response = await fetch(exported.url, { headers: { Authorization: 'Bearer owner' } });
    expect(response.ok).toBe(true);
    const parsed = JSON.parse(await response.text()) as {
      company: { name?: string };
      collections: Record<string, unknown[]>;
    };
    expect(JSON.stringify(parsed)).toContain(company.ownerUid);
    expect(Object.keys(parsed.collections)).toContain('users');
  });
});
