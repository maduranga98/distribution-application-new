import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import type { Costing, CostingValues } from '../lib/costing';
import { addAuditEntry, type AuditActor } from './audit';

function summary(values: CostingValues) {
  return {
    extrasQty: values.extrasQty,
    costLines: values.extras.length,
    wastageBp: values.wastageBp,
    markupBp: values.markupBp,
  };
}

/**
 * Saves a product's costing and its audit entry in one batch. It changes no
 * price and moves no stock.
 */
export async function saveCosting(params: {
  companyId: string;
  actor: AuditActor;
  productId: string;
  previous: Costing | null;
  values: CostingValues;
}): Promise<void> {
  const { companyId, actor, productId, previous, values } = params;
  const batch = writeBatch(db);
  batch.set(doc(db, 'companies', companyId, 'productCostings', productId), {
    extrasQty: values.extrasQty,
    extras: values.extras,
    wastageBp: values.wastageBp,
    markupBp: values.markupBp,
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  });
  addAuditEntry(batch, companyId, actor, {
    what: previous ? 'costing.update' : 'costing.create',
    old: previous ? summary(previous) : {},
    new: summary(values),
    extra: { productId },
  });
  await batch.commit();
}
