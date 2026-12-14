import {
  collection,
  deleteField,
  doc,
  serverTimestamp,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { db } from '../firebase';
import { readDraft, targetId, type Target, type TargetDraft, type TargetFields } from '../lib/targets';
import { isMonth } from '../lib/monthlySales';
import { addAuditEntry, type AuditActor } from './audit';

export type SaveTargetsResult = { created: number; updated: number; skipped: number };

/** A row the grid could not save, with the rep it belongs to. */
export class TargetDraftError extends Error {
  constructor(
    readonly repId: string,
    readonly reason: 'invalid_amount' | 'invalid_visits' | 'note_too_long',
  ) {
    super(`Invalid target for ${repId}: ${reason}`);
  }
}

function fieldsEqual(target: Target, fields: TargetFields): boolean {
  return (
    target.salesTarget === fields.salesTarget &&
    target.collectionTarget === fields.collectionTarget &&
    target.visitsTarget === fields.visitsTarget &&
    target.note === fields.note
  );
}

/**
 * Saves one month of targets in one batch (action target.write). New targets are
 * created, existing ones updated (the rules need the two shapes to differ); a row
 * left empty over an existing target sets it to zero, because nothing is deleted.
 * Every row is checked first, so one bad row saves nothing. A single audit entry
 * carries the distributor's own id, which the rules already allow.
 */
export async function saveTargets(params: {
  companyId: string;
  actor: AuditActor;
  /** The signed-in distributor's own id (the session claim). */
  distributorId: string;
  month: string;
  drafts: readonly TargetDraft[];
  existing: readonly Target[];
}): Promise<SaveTargetsResult> {
  const { companyId, actor, distributorId, month, drafts, existing } = params;
  if (!isMonth(month)) throw new RangeError(`Invalid month: ${month}`);
  const current = new Map(existing.map((target) => [target.repId, target]));
  const result: SaveTargetsResult = { created: 0, updated: 0, skipped: 0 };

  type Plan = { repId: string; fields: TargetFields; existing: Target | undefined };
  const plans: Plan[] = [];
  for (const draft of drafts) {
    const read = readDraft(draft);
    if (!read.ok) throw new TargetDraftError(draft.repId, read.error);
    const before = current.get(draft.repId);
    const fields: TargetFields = read.empty
      ? { salesTarget: 0, collectionTarget: 0, visitsTarget: null, note: '' }
      : read.fields;
    if (read.empty && !before) {
      result.skipped += 1;
      continue;
    }
    if (before && fieldsEqual(before, fields)) {
      result.skipped += 1;
      continue;
    }
    plans.push({ repId: draft.repId, fields, existing: before });
  }
  if (plans.length === 0) return result;

  const batch = writeBatch(db);
  const targets = collection(db, 'companies', companyId, 'targets');
  for (const plan of plans) {
    const ref: DocumentReference = doc(targets, targetId(plan.repId, month));
    if (plan.existing) {
      batch.update(ref, {
        salesTarget: plan.fields.salesTarget,
        collectionTarget: plan.fields.collectionTarget,
        visitsTarget: plan.fields.visitsTarget === null ? deleteField() : plan.fields.visitsTarget,
        note: plan.fields.note,
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
      result.updated += 1;
    } else {
      batch.set(ref, {
        distributorId,
        repId: plan.repId,
        month,
        salesTarget: plan.fields.salesTarget,
        collectionTarget: plan.fields.collectionTarget,
        ...(plan.fields.visitsTarget === null ? {} : { visitsTarget: plan.fields.visitsTarget }),
        note: plan.fields.note,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
      result.created += 1;
    }
  }
  addAuditEntry(batch, companyId, actor, {
    what: 'target.write',
    old: {},
    new: { month, created: result.created, updated: result.updated },
    extra: { distributorId },
  });
  await batch.commit();
  return result;
}
