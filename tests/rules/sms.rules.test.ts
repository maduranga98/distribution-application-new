import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { COMPANY_A, COMPANY_B, as, createEnv, type UserKey } from './helpers';

let env: RulesTestEnvironment;
const A = `companies/${COMPANY_A}`;
const B = `companies/${COMPANY_B}`;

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
    const entry = { status: 'sent', to: '+94771234567', distributorId: 'd1', parts: 1 };
    await db.doc(`${A}/smsLog/s1`).set(entry);
    await db.doc(`${B}/smsLog/s1`).set(entry);
  });
});

describe('smsLog', () => {
  it.each<UserKey>(['ownerA', 'managerA'])('lets %s read the log', async (key) => {
    await assertSucceeds(as(env, key).firestore().doc(`${A}/smsLog/s1`).get());
    await assertSucceeds(as(env, key).firestore().collection(`${A}/smsLog`).get());
  });

  it.each<UserKey>(['storeA', 'distributorA1', 'repA1'])('hides the log from %s', async (key) => {
    await assertFails(as(env, key).firestore().doc(`${A}/smsLog/s1`).get());
  });

  it('keeps one company out of another', async () => {
    await assertFails(as(env, 'ownerA').firestore().doc(`${B}/smsLog/s1`).get());
  });

  it.each<UserKey>(['ownerA', 'managerA', 'storeA', 'distributorA1'])(
    'refuses every write from %s',
    async (key) => {
      const db = as(env, key).firestore();
      await assertFails(db.doc(`${A}/smsLog/new`).set({ status: 'queued' }));
      await assertFails(db.doc(`${A}/smsLog/s1`).update({ status: 'sent', cost: 0 }));
      await assertFails(db.doc(`${A}/smsLog/s1`).delete());
    },
  );
});
