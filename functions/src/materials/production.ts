import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { adminDb } from '../admin';
import { readCaller } from '../auth/caller';
import type { Caller } from '../auth/policy';
import { parseInput } from '../auth/schemas';
import { callable } from '../observe/log';
import { MAX_QUANTITY } from '../stock/limits';
import { materialBalanceId } from './model';

const id = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);

const schema = z.object({
  /** Made by the client, so a retried call records the production once. */
  requestId: id,
  productId: id,
  storeId: id,
  qty: z.number().int().min(1).max(MAX_QUANTITY),
  note: z.string().trim().max(300).default(''),
});

export type ProductionResult = { productionId: string; noop: boolean };

const whole = (value: unknown): number =>
  typeof value === 'number' && Number.isSafeInteger(value) ? value : 0;

/** Base units in one display unit; mirrors UNIT_FACTOR in src/lib/materials.ts. */
const factorOf = (unit: unknown): bigint => (unit === 'pcs' ? 1n : 1000n);

/**
 * Records that a product was made: takes its recipe's raw materials out of the
 * store and adds the product to company stock, all in one transaction. Nothing
 * changes if any material is short. In direct mode the product goes to the
 * selling stock (dist_self), otherwise into the same store. Action: material.move
 */
export async function runRecordProduction(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<ProductionResult> {
  if (!['owner', 'manager', 'store'].includes(caller.role)) {
    throw new HttpsError('permission-denied', 'Your role cannot do this.');
  }
  const input = parseInput(schema, data);
  const companyRef = db.doc(`companies/${caller.companyId}`);
  const productionRef = companyRef.collection('productions').doc(input.requestId);

  return db.runTransaction(async (tx): Promise<ProductionResult> => {
    const [existing, company, product, recipe, store, user] = await Promise.all([
      tx.get(productionRef),
      tx.get(companyRef),
      tx.get(companyRef.collection('products').doc(input.productId)),
      tx.get(companyRef.collection('recipes').doc(input.productId)),
      tx.get(companyRef.collection('stores').doc(input.storeId)),
      tx.get(companyRef.collection('users').doc(caller.uid)),
    ]);
    if (existing.exists) return { productionId: productionRef.id, noop: true };
    if (!product.exists || product.get('active') === false) {
      throw new HttpsError('failed-precondition', 'That product is not active.');
    }
    if (!store.exists || store.get('active') === false) {
      throw new HttpsError('failed-precondition', 'That store is not active.');
    }
    const outputQty = whole(recipe.get('outputQty'));
    const stored: unknown = recipe.get('lines');
    const lines = (Array.isArray(stored) ? stored : []) as {
      materialId?: unknown;
      qty?: unknown;
    }[];
    if (!recipe.exists || outputQty < 1 || lines.length === 0) {
      throw new HttpsError('failed-precondition', 'That product has no recipe.');
    }

    // The same material on two lines is added together before stock is checked.
    const needed = new Map<string, bigint>();
    for (const line of lines) {
      const materialId = typeof line.materialId === 'string' ? line.materialId : '';
      const qty = whole(line.qty);
      if (materialId === '' || materialId.includes('/') || qty < 1) {
        throw new HttpsError('failed-precondition', 'The recipe is not valid.');
      }
      needed.set(materialId, (needed.get(materialId) ?? 0n) + BigInt(qty));
    }

    const items = [...needed].map(([materialId, perBatch]) => ({
      materialId,
      // Rounded up: part of a gram used is a gram gone.
      qty: Number((perBatch * BigInt(input.qty) + BigInt(outputQty) - 1n) / BigInt(outputQty)),
      materialRef: companyRef.collection('rawMaterials').doc(materialId),
      balanceRef: companyRef
        .collection('materialBalances')
        .doc(materialBalanceId(input.storeId, materialId)),
    }));
    const materials = await Promise.all(items.map((item) => tx.get(item.materialRef)));
    const balances = await Promise.all(items.map((item) => tx.get(item.balanceRef)));

    let cost = 0n;
    items.forEach((item, index) => {
      const material = materials[index];
      if (!material?.exists) {
        throw new HttpsError('failed-precondition', 'A raw material in the recipe is missing.');
      }
      if (whole(balances[index]?.get('qty')) < item.qty) {
        throw new HttpsError(
          'failed-precondition',
          `There is not enough ${String(material.get('name') ?? 'raw material')} in this store.`,
        );
      }
      const factor = factorOf(material.get('unit'));
      const price = BigInt(whole(material.get('cost')));
      cost += (BigInt(item.qty) * price * 2n + factor) / (factor * 2n);
    });

    const name: unknown = user.get('name');
    const who = {
      createdBy: caller.uid,
      createdByName: typeof name === 'string' ? name : '',
      createdAt: FieldValue.serverTimestamp(),
    };
    items.forEach((item, index) => {
      tx.create(companyRef.collection('materialMovements').doc(`${input.requestId}_${index}`), {
        kind: 'production',
        materialId: item.materialId,
        storeId: input.storeId,
        qty: item.qty,
        delta: -item.qty,
        unitCost: null,
        supplier: '',
        note: String(product.get('name') ?? ''),
        refId: input.requestId,
        ...who,
      });
      tx.set(item.balanceRef, {
        materialId: item.materialId,
        storeId: input.storeId,
        qty: whole(balances[index]?.get('qty')) - item.qty,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    // The finished goods enter company stock; onStockMovementCreated applies it.
    const direct = company.get('settings.mode') === 'direct';
    tx.create(companyRef.collection('stockMovements').doc(`prod_${input.requestId}`), {
      type: 'production',
      productId: input.productId,
      qty: input.qty,
      fromLocation: null,
      toLocation: direct ? 'dist_self' : `store_${input.storeId}`,
      refType: 'production',
      refId: input.requestId,
      note: input.note,
      distributorId: direct ? 'self' : null,
      ...who,
    });
    tx.create(productionRef, {
      productId: input.productId,
      storeId: input.storeId,
      qty: input.qty,
      materials: items.map((item) => ({ materialId: item.materialId, qty: item.qty })),
      materialCost: Number(cost),
      note: input.note,
      ...who,
    });
    return { productionId: productionRef.id, noop: false };
  });
}

/** { requestId, productId, storeId, qty, note? } */
export const recordProduction = onCall<unknown, Promise<ProductionResult>>(
  callable('recordProduction', async (request) =>
    runRecordProduction(readCaller(request), request.data),
  ),
);
