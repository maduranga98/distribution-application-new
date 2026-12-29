import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import type { Recipe, RecipeLine } from '../lib/recipes';
import { addAuditEntry, type AuditActor } from './audit';

/** Creates or replaces the recipe of one product, with its audit entry. */
export async function saveRecipe(params: {
  companyId: string;
  actor: AuditActor;
  productId: string;
  outputQty: number;
  lines: readonly RecipeLine[];
  previous: Recipe | null;
}): Promise<void> {
  const { companyId, actor, productId, outputQty, lines, previous } = params;
  const ref = doc(db, 'companies', companyId, 'recipes', productId);
  const batch = writeBatch(db);
  const fields = {
    productId,
    outputQty,
    lines: lines.map(({ materialId, qty }) => ({ materialId, qty })),
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  };
  if (previous) batch.update(ref, fields);
  else batch.set(ref, { ...fields, createdAt: serverTimestamp(), createdBy: actor.uid });
  const summary = (items: readonly RecipeLine[]) =>
    items.map((line) => `${line.materialId}:${line.qty}`).join(',');
  addAuditEntry(batch, companyId, actor, {
    what: previous ? 'recipe.update' : 'recipe.create',
    old: previous ? { outputQty: previous.outputQty, lines: summary(previous.lines) } : {},
    new: { outputQty, lines: summary(lines) },
    extra: { productId },
  });
  await batch.commit();
}
