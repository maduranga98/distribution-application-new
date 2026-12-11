import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const PROJECT_ID = 'demo-company-mode';
let env: RulesTestEnvironment;

const COMPANY = 'acme';
const companyRef = (
  db: ReturnType<ReturnType<RulesTestEnvironment['authenticatedContext']>['firestore']>,
) => doc(db, 'companies', COMPANY);

function as(role: string, companyId = COMPANY) {
  return env.authenticatedContext(`user-${role}`, { companyId, role }).firestore();
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'companies', COMPANY), {
      name: 'Acme',
      settings: { mode: 'principal', vatRate: 18, smsSenderId: 'ACME' },
    });
  });
});

describe('company document', () => {
  it('lets owners and managers update editable settings', async () => {
    for (const role of ['owner', 'manager']) {
      await assertSucceeds(
        updateDoc(companyRef(as(role)), { name: 'Acme Ltd', 'settings.vatRate': 15 }),
      );
    }
  });

  it('blocks other roles and other companies', async () => {
    for (const role of ['store', 'distributor', 'rep']) {
      await assertFails(updateDoc(companyRef(as(role)), { 'settings.vatRate': 15 }));
    }
    await assertFails(updateDoc(companyRef(as('owner', 'other')), { 'settings.vatRate': 15 }));
  });

  it('blocks signed-out writes', async () => {
    const anon = env.unauthenticatedContext().firestore();
    await assertFails(updateDoc(companyRef(anon), { 'settings.vatRate': 15 }));
  });

  it('keeps mode and sender ID out of client reach', async () => {
    await assertFails(updateDoc(companyRef(as('owner')), { 'settings.mode': 'direct' }));
    await assertFails(updateDoc(companyRef(as('owner')), { 'settings.smsSenderId': 'EVIL' }));
  });

  it('rejects unknown top-level fields and an empty name', async () => {
    await assertFails(updateDoc(companyRef(as('owner')), { plan: 'free' }));
    await assertFails(updateDoc(companyRef(as('owner')), { name: '' }));
  });

  it('cannot be deleted by clients', async () => {
    await assertFails(deleteDoc(companyRef(as('owner'))));
  });

  it('is readable by members only', async () => {
    await assertSucceeds(getDoc(companyRef(as('rep'))));
    await assertFails(getDoc(companyRef(as('owner', 'other'))));
  });
});

describe('audit log', () => {
  const entry = (role: string, uid = `user-${role}`) => ({
    at: serverTimestamp(),
    what: 'settings.sales',
    who: { uid, email: '', name: '', role },
    old: { vatRate: 18 },
    new: { vatRate: 15 },
  });

  it('is create-only for owners and managers', async () => {
    const db = as('owner');
    const ref = doc(db, 'companies', COMPANY, 'auditLog', 'a1');
    await assertSucceeds(setDoc(ref, entry('owner')));
    await assertFails(updateDoc(ref, { what: 'tampered' }));
    await assertFails(deleteDoc(ref));
    await assertSucceeds(getDoc(ref));
  });

  it('must name the real caller and use the server time', async () => {
    const db = as('owner');
    const ref = doc(db, 'companies', COMPANY, 'auditLog', 'a2');
    await assertFails(setDoc(ref, entry('owner', 'someone-else')));
    await assertFails(setDoc(ref, { ...entry('owner'), at: Timestamp.fromMillis(1) }));
    await assertFails(setDoc(ref, entry('manager')));
  });

  it('is closed to other roles', async () => {
    const ref = doc(as('store'), 'companies', COMPANY, 'auditLog', 'a3');
    await assertFails(setDoc(ref, entry('store')));
    await assertFails(getDoc(ref));
  });
});

describe('counters and setup collections', () => {
  it('are read-only for staff', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'companies', COMPANY, 'counters', 'order'), {
        value: 4,
      });
    });
    const owner = as('owner');
    await assertSucceeds(getDoc(doc(owner, 'companies', COMPANY, 'counters', 'order')));
    await assertFails(setDoc(doc(owner, 'companies', COMPANY, 'counters', 'order'), { value: 0 }));
    await assertFails(getDoc(doc(as('rep'), 'companies', COMPANY, 'counters', 'order')));
    await assertFails(setDoc(doc(owner, 'companies', COMPANY, 'products', 'p1'), { name: 'x' }));
    await assertSucceeds(getDoc(doc(owner, 'companies', COMPANY, 'products', 'p1')));
  });
});
