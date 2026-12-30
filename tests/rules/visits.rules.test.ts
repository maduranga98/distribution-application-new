import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import { COMPANY_A, as, createEnv, type UserKey } from './helpers';

let env: RulesTestEnvironment;
const A = `companies/${COMPANY_A}`;
const DATE = '2026-12-29';
const ID = `rep1_${DATE}_c1`;

function fresh(extra: Record<string, unknown> = {}) {
  return {
    distributorId: 'd1',
    repId: 'rep1',
    customerId: 'c1',
    routeId: 'r1',
    date: DATE,
    createdBy: 'rep1',
    createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    ...extra,
  };
}

const visit = (key: UserKey, id = ID) => as(env, key).firestore().doc(`${A}/visits/${id}`);

beforeAll(async () => {
  env = await createEnv({ firestore: true });
});
afterAll(async () => {
  await env.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    await context
      .firestore()
      .doc(A)
      .set({ name: 'A', settings: { mode: 'principal' } });
  });
});

describe('visits', () => {
  it('lets a rep mark a visit of their own, once', async () => {
    await assertSucceeds(visit('repA1').set(fresh()));
    await assertFails(visit('repA1').set(fresh({ routeId: 'r2' })));
    await assertFails(visit('repA1').delete());
  });

  it('refuses another id, rep, distributor or extra field', async () => {
    await assertFails(visit('repA1', 'anything').set(fresh()));
    await assertFails(visit('repA1').set(fresh({ repId: 'rep2' })));
    await assertFails(visit('repA1').set(fresh({ distributorId: 'd2' })));
    await assertFails(visit('repA1').set(fresh({ note: 'x' })));
  });

  it('takes a reason and the position, or a sale without a reason', async () => {
    const location = { lat: 6.9, lng: 79.8, accuracy: 12 };
    await assertSucceeds(
      visit('repA1').set(fresh({ outcome: 'noSale', reason: 'closed', location })),
    );
    await assertSucceeds(
      visit('repA1', `rep1_${DATE}_c2`).set(
        fresh({ customerId: 'c2', outcome: 'sale', location: null }),
      ),
    );
    const other = (extra: Record<string, unknown>) =>
      visit('repA1', `rep1_${DATE}_c3`).set(fresh({ customerId: 'c3', ...extra }));
    await assertFails(other({ outcome: 'noSale' }));
    await assertFails(other({ outcome: 'noSale', reason: 'bored' }));
    await assertFails(other({ outcome: 'sale', reason: 'closed' }));
    await assertFails(other({ outcome: 'sale', location: { lat: 'x', lng: 1, accuracy: 1 } }));
  });

  it('is read by the rep, their distributor and the company staff', async () => {
    await assertSucceeds(visit('repA1').set(fresh()));
    await assertSucceeds(visit('repA1').get());
    await assertSucceeds(visit('distributorA1').get());
    await assertSucceeds(visit('ownerA').get());
    await assertFails(visit('distributorA2').get());
  });
});
