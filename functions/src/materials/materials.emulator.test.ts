import { randomUUID } from 'node:crypto';
import type { HttpsError } from 'firebase-functions/v2/https';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { runPostMaterialMovement } from './post';
import { runRecordProduction } from './production';

const db = adminDb();

async function world() {
  const companyId = `co-${randomUUID()}`;
  const co = db.doc(`companies/${companyId}`);
  await co.collection('stores').doc('s1').set({ name: 'Main', active: true });
  await co.collection('rawMaterials').doc('m1').set({ name: 'Sugar', cost: 100, active: true });
  const caller = (role: Caller['role']): Caller => ({
    uid: `${role}-user`,
    companyId,
    role,
    distributorId: role === 'distributor' ? 'd1' : null,
  });
  return { co, caller };
}

const move = (over: Record<string, unknown> = {}) => ({
  requestId: randomUUID(),
  kind: 'receive',
  storeId: 's1',
  materialId: 'm1',
  qty: 5000,
  ...over,
});

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: HttpsError) => error.code,
  );

describe('postMaterialMovement', () => {
  it('adds and takes stock and records the price paid', async () => {
    const { co, caller } = await world();
    await runPostMaterialMovement(caller('owner'), move({ unitCost: 250 }));
    const used = await runPostMaterialMovement(caller('store'), move({ kind: 'use', qty: 2000 }));
    expect(used.qty).toBe(3000);
    expect((await co.collection('materialBalances').doc('s1_m1').get()).get('qty')).toBe(3000);
    expect((await co.collection('rawMaterials').doc('m1').get()).get('cost')).toBe(250);
  });

  it('posts a repeated request once', async () => {
    const { co, caller } = await world();
    const input = move();
    await runPostMaterialMovement(caller('manager'), input);
    const again = await runPostMaterialMovement(caller('manager'), input);
    expect(again).toMatchObject({ qty: 5000, noop: true });
    expect((await co.collection('materialMovements').get()).size).toBe(1);
  });

  it('refuses to go below zero, a store price and outsiders', async () => {
    const { caller } = await world();
    expect(await code(runPostMaterialMovement(caller('owner'), move({ kind: 'use' })))).toBe(
      'failed-precondition',
    );
    expect(await code(runPostMaterialMovement(caller('store'), move({ unitCost: 1 })))).toBe(
      'permission-denied',
    );
    expect(await code(runPostMaterialMovement(caller('distributor'), move()))).toBe(
      'permission-denied',
    );
    expect(await code(runPostMaterialMovement(caller('owner'), move({ kind: 'waste' })))).toBe(
      'invalid-argument',
    );
  });
});

describe('recordProduction', () => {
  async function recipeWorld(stock: number) {
    const made = await world();
    await made.co.collection('products').doc('p1').set({ name: 'Syrup', active: true });
    await made.co
      .collection('recipes')
      .doc('p1')
      .set({ outputQty: 10, lines: [{ materialId: 'm1', qty: 500 }] });
    await made.co.collection('rawMaterials').doc('m1').update({ unit: 'kg', cost: 30_000 });
    await made.co
      .collection('materialBalances')
      .doc('s1_m1')
      .set({ materialId: 'm1', storeId: 's1', qty: stock });
    return made;
  }
  const make = () => ({ requestId: randomUUID(), productId: 'p1', storeId: 's1', qty: 30 });

  it('takes the recipe out of stock and adds the product, once', async () => {
    const { co, caller } = await recipeWorld(2000);
    const input = make();
    await runRecordProduction(caller('store'), input);
    expect(await runRecordProduction(caller('store'), input)).toMatchObject({ noop: true });
    expect((await co.collection('materialBalances').doc('s1_m1').get()).get('qty')).toBe(500);
    const production = await co.collection('productions').doc(input.requestId).get();
    expect(production.get('materialCost')).toBe(45_000);
    const goods = await co.collection('stockMovements').doc(`prod_${input.requestId}`).get();
    expect(goods.data()).toMatchObject({ type: 'production', qty: 30, toLocation: 'store_s1' });
  });

  it('changes nothing when a material is short', async () => {
    const { co, caller } = await recipeWorld(1000);
    expect(await code(runRecordProduction(caller('owner'), make()))).toBe('failed-precondition');
    expect((await co.collection('productions').get()).size).toBe(0);
    expect((await co.collection('materialBalances').doc('s1_m1').get()).get('qty')).toBe(1000);
  });
});
