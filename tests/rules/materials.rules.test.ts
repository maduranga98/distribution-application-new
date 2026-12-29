import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { COMPANY_A, USERS, as, createEnv, type UserKey } from './helpers';

let env: RulesTestEnvironment;
const A = `companies/${COMPANY_A}`;

const material = {
  code: 'SUG',
  name: 'Sugar',
  unit: 'kg',
  cost: 30_000,
  reorderLevel: 0,
  supplier: '',
  active: true,
};
const PATHS = [
  'rawMaterials/m1',
  'materialBalances/s1_m1',
  'materialMovements/x1',
  'recipes/p1',
  'productions/r1',
];
const recipe = { productId: 'p1', outputQty: 10, lines: [{ materialId: 'm1', qty: 500 }] };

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
    await db.doc(`${A}/rawMaterials/m1`).set(material);
    await db.doc(`${A}/materialBalances/s1_m1`).set({ materialId: 'm1', storeId: 's1', qty: 5 });
    await db.doc(`${A}/materialMovements/x1`).set({ materialId: 'm1', storeId: 's1', qty: 5 });
    await db.doc(`${A}/recipes/p1`).set(recipe);
    await db.doc(`${A}/productions/r1`).set({ productId: 'p1', qty: 1 });
  });
});

const doc = (key: UserKey, path: string) => as(env, key).firestore().doc(`${A}/${path}`);

describe('raw materials', () => {
  it('are read by owner, manager and store only', async () => {
    for (const path of PATHS) {
      for (const key of ['ownerA', 'managerA', 'storeA'] as const) {
        await assertSucceeds(doc(key, path).get());
      }
      for (const key of ['distributorA1', 'repA1', 'ownerB'] as const) {
        await assertFails(doc(key, path).get());
      }
    }
  });

  it('are created and edited by owner and manager only', async () => {
    await assertSucceeds(doc('ownerA', 'rawMaterials/m2').set(material));
    await assertSucceeds(doc('managerA', 'rawMaterials/m1').update({ cost: 31_000 }));
    await assertFails(doc('storeA', 'rawMaterials/m1').update({ cost: 1 }));
    await assertFails(doc('distributorA1', 'rawMaterials/m3').set(material));
  });

  it('keep their unit, hold whole cents and are never deleted', async () => {
    await assertFails(doc('ownerA', 'rawMaterials/m1').update({ unit: 'l' }));
    await assertFails(doc('ownerA', 'rawMaterials/m1').update({ cost: 1.5 }));
    await assertFails(doc('ownerA', 'rawMaterials/m1').delete());
  });

  it('have stock and history that no client writes', async () => {
    await assertFails(doc('ownerA', 'materialBalances/s1_m1').update({ qty: 100 }));
    await assertFails(doc('ownerA', 'materialMovements/x2').set({ qty: 1 }));
  });

  it('has recipes that owner and manager write, and production that no client writes', async () => {
    await assertSucceeds(doc('managerA', 'recipes/p1').update({ outputQty: 12 }));
    await assertFails(doc('storeA', 'recipes/p1').update({ outputQty: 1 }));
    await assertFails(doc('ownerA', 'recipes/p2').set(recipe));
    await assertFails(doc('ownerA', 'productions/r2').set({ productId: 'p1', qty: 1 }));
  });

  it('refuses changes from a user whose stock area is switched off', async () => {
    const db = env
      .authenticatedContext(USERS.managerA.uid, { ...USERS.managerA.claims, off: ['stock'] })
      .firestore();
    await assertFails(db.doc(`${A}/rawMaterials/m1`).update({ cost: 1 }));
    await assertFails(db.doc(`${A}/recipes/p1`).update({ outputQty: 2 }));
    await assertSucceeds(db.doc(`${A}/rawMaterials/m1`).get());
  });
});
