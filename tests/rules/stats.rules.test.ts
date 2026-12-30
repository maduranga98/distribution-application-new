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
    const day = { date: '2026-12-10', sales: 100 };
    await db.doc(`${A}/dailyStats/2026-12-10_company`).set({
      ...day,
      scope: 'company',
      distributorId: '',
    });
    await db
      .doc(`${A}/dailyStats/2026-12-10_d_d1`)
      .set({ ...day, scope: 'd_d1', distributorId: 'd1' });
    await db
      .doc(`${A}/dailyStats/2026-12-10_d_d2`)
      .set({ ...day, scope: 'd_d2', distributorId: 'd2' });
    await db.doc(`${A}/statsTotals/company`).set({ distributorId: '', shopReceivable: 5 });
    await db.doc(`${A}/statsTotals/d_d1`).set({ distributorId: 'd1', shopReceivable: 5 });
    await db.doc(`${B}/dailyStats/2026-12-10_company`).set({ ...day, distributorId: '' });
  });
});

describe('dailyStats and statsTotals reads', () => {
  it('lets a rep read only their own day totals', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      for (const rep of ['rep1', 'rep2']) {
        await db
          .doc(`${A}/dailyStats/2026-12-10_r_${rep}`)
          .set({ date: '2026-12-10', scope: `r_${rep}`, distributorId: 'd1' });
      }
    });
    const db = as(env, 'repA1').firestore();
    await assertSucceeds(
      db
        .collection(`${A}/dailyStats`)
        .where('distributorId', '==', 'd1')
        .where('scope', '==', 'r_rep1')
        .where('date', '>=', '2026-12-01')
        .orderBy('date', 'asc')
        .get(),
    );
    await assertFails(db.doc(`${A}/dailyStats/2026-12-10_r_rep2`).get());
    await assertFails(db.doc(`${A}/dailyStats/2026-12-10_d_d1`).get());
  });

  it.each<UserKey>(['ownerA', 'managerA'])(
    'lets %s read every document and query them',
    async (key) => {
      const db = as(env, key).firestore();
      await assertSucceeds(db.doc(`${A}/dailyStats/2026-12-10_company`).get());
      await assertSucceeds(db.doc(`${A}/dailyStats/2026-12-10_d_d2`).get());
      await assertSucceeds(db.doc(`${A}/statsTotals/company`).get());
      await assertSucceeds(
        db
          .collection(`${A}/dailyStats`)
          .where('scope', '==', 'company')
          .where('date', '>=', '2026-12-01')
          .get(),
      );
    },
  );

  it('lets a distributor read only its own documents', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertSucceeds(db.doc(`${A}/dailyStats/2026-12-10_d_d1`).get());
    await assertSucceeds(db.doc(`${A}/statsTotals/d_d1`).get());
    await assertSucceeds(
      db
        .collection(`${A}/dailyStats`)
        .where('distributorId', '==', 'd1')
        .where('scope', '==', 'd_d1')
        .get(),
    );
    await assertFails(db.doc(`${A}/dailyStats/2026-12-10_d_d2`).get());
    await assertFails(db.doc(`${A}/dailyStats/2026-12-10_company`).get());
    await assertFails(db.doc(`${A}/statsTotals/company`).get());
    await assertFails(db.collection(`${A}/dailyStats`).where('scope', '==', 'company').get());
    await assertFails(db.collection(`${A}/dailyStats`).get());
  });

  it.each<UserKey>(['storeA', 'repA1'])('hides the statistics from %s', async (key) => {
    const db = as(env, key).firestore();
    await assertFails(db.doc(`${A}/dailyStats/2026-12-10_company`).get());
    await assertFails(db.doc(`${A}/statsTotals/company`).get());
  });

  it('keeps one company out of another', async () => {
    await assertFails(
      as(env, 'ownerA').firestore().doc(`${B}/dailyStats/2026-12-10_company`).get(),
    );
    await assertFails(
      as(env, 'ownerB').firestore().doc(`${A}/dailyStats/2026-12-10_company`).get(),
    );
  });

  it.each<UserKey>(['ownerA', 'managerA', 'storeA', 'distributorA1', 'repA1'])(
    'refuses every write from %s',
    async (key) => {
      const db = as(env, key).firestore();
      await assertFails(db.doc(`${A}/dailyStats/2026-12-10_company`).set({ sales: 1 }));
      await assertFails(db.doc(`${A}/dailyStats/2026-12-10_company`).update({ sales: 1 }));
      await assertFails(db.doc(`${A}/dailyStats/2026-12-10_company`).delete());
      await assertFails(db.doc(`${A}/statsTotals/company`).set({ shopReceivable: 1 }));
      await assertFails(db.doc(`${A}/statsProcessed/inv_x`).get());
    },
  );
});

describe('the daily summary setting', () => {
  it('lets owner and manager switch it, nobody else', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await context
        .firestore()
        .doc(A)
        .set({ name: 'A', settings: { mode: 'principal' } });
    });
    await assertSucceeds(
      as(env, 'managerA').firestore().doc(A).update({ 'settings.dailySummaryEmail': true }),
    );
    await assertFails(
      as(env, 'storeA').firestore().doc(A).update({ 'settings.dailySummaryEmail': false }),
    );
    await assertFails(
      as(env, 'distributorA1').firestore().doc(A).update({ 'settings.dailySummaryEmail': false }),
    );
  });
});
