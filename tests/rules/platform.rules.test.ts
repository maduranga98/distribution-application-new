import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { COMPANY_A, as, createEnv } from './helpers';

let env: RulesTestEnvironment;
const A = `companies/${COMPANY_A}`;
const PLATFORM_COLLECTIONS = [
  'platformCompanies',
  'companyStats',
  'platformAuditLog',
  'platformUsers',
];

const platformAdmin = () => env.authenticatedContext('platform-1', { platformAdmin: true });
const notAdmin = () => env.authenticatedContext('platform-2', { platformAdmin: false });

beforeAll(async () => {
  env = await createEnv({ firestore: true });
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await db.doc(`${A}/settings/main`).set({ mode: 'principal' });
    await db.doc(`${A}/products/p1`).set({ name: 'Tea', active: true });
    for (const name of PLATFORM_COLLECTIONS)
      await db.doc(`${name}/x`).set({ companyId: COMPANY_A });
    await db.doc('platformCompanyNames/acme').set({ companyId: COMPANY_A });
  });
});

describe('platform collections', () => {
  it.each(PLATFORM_COLLECTIONS)('%s can be read by a platform admin', async (name) => {
    await assertSucceeds(platformAdmin().firestore().doc(`${name}/x`).get());
  });

  it.each(PLATFORM_COLLECTIONS)('%s can be listed by a platform admin', async (name) => {
    await assertSucceeds(platformAdmin().firestore().collection(name).get());
  });

  it.each(PLATFORM_COLLECTIONS)(
    '%s is closed to a company owner, anyone else and signed-out visitors',
    async (name) => {
      await assertFails(as(env, 'ownerA').firestore().doc(`${name}/x`).get());
      await assertFails(as(env, 'managerA').firestore().collection(name).get());
      await assertFails(notAdmin().firestore().doc(`${name}/x`).get());
      await assertFails(env.unauthenticatedContext().firestore().doc(`${name}/x`).get());
    },
  );

  it.each(PLATFORM_COLLECTIONS)(
    '%s is never written by a client, not even a platform admin',
    async (name) => {
      const db = platformAdmin().firestore();
      await assertFails(db.doc(`${name}/new`).set({ companyId: COMPANY_A }));
      await assertFails(db.doc(`${name}/x`).update({ companyId: 'other' }));
      await assertFails(db.doc(`${name}/x`).delete());
      await assertFails(
        as(env, 'ownerA').firestore().doc(`${name}/new`).set({ companyId: COMPANY_A }),
      );
    },
  );

  it('the name registry is closed to every client', async () => {
    const db = platformAdmin().firestore();
    await assertFails(db.doc('platformCompanyNames/acme').get());
    await assertFails(db.doc('platformCompanyNames/other').set({ companyId: 'x' }));
    await assertFails(as(env, 'ownerA').firestore().doc('platformCompanyNames/acme').get());
  });

  it('stats event markers are closed to clients', async () => {
    await assertFails(platformAdmin().firestore().doc('companyStats/x/events/e1').set({ a: 1 }));
    await assertFails(as(env, 'ownerA').firestore().doc('companyStats/x/events/e1').get());
  });
});

describe('a platform admin reads company data only through the support callable', () => {
  it('has no access to company documents', async () => {
    const db = platformAdmin().firestore();
    await assertFails(db.doc(`${A}/products/p1`).get());
    await assertFails(db.collection(`${A}/products`).get());
    await assertFails(db.doc(`${A}/settings/main`).get());
    await assertFails(db.doc(`${A}/products/p2`).set({ name: 'Rice', active: true }));
  });
});

describe('a suspended company', () => {
  const owner = () => as(env, 'ownerA').firestore();

  it('works normally while active or when it has no status yet', async () => {
    await assertSucceeds(owner().doc(`${A}/products/p1`).get());
    await env.withSecurityRulesDisabled((context) =>
      context.firestore().doc(`companies/${COMPANY_A}`).set({ name: 'A', status: 'active' }),
    );
    await assertSucceeds(owner().doc(`${A}/products/p1`).get());
  });

  it('cannot read or write once suspended, for any role', async () => {
    await env.withSecurityRulesDisabled((context) =>
      context.firestore().doc(`companies/${COMPANY_A}`).set({ name: 'A', status: 'suspended' }),
    );
    await assertFails(owner().doc(`${A}/products/p1`).get());
    await assertFails(owner().collection(`${A}/products`).get());
    await assertFails(owner().doc(`${A}/products/p2`).set({ name: 'Rice', active: true }));
    await assertFails(as(env, 'managerA').firestore().doc(`${A}/products/p1`).get());
    await assertFails(as(env, 'repA1').firestore().doc(`${A}/products/p1`).get());
  });

  it('is restored when it is reactivated', async () => {
    const set = (status: string) =>
      env.withSecurityRulesDisabled((context) =>
        context.firestore().doc(`companies/${COMPANY_A}`).set({ name: 'A', status }),
      );
    await set('suspended');
    await assertFails(owner().doc(`${A}/products/p1`).get());
    await set('active');
    await assertSucceeds(owner().doc(`${A}/products/p1`).get());
  });
});
