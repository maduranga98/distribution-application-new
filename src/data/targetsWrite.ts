import {
  collection,
  deleteField,
  doc,
  serverTimestamp,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  readDraft,
  subjectIdOf,
  subjectTargetId,
  type Subject,
  type Target,
  type TargetDraft,
  type TargetFields,
} from '../lib/targets';
import { isMonth } from '../lib/monthlySales';
import { addAuditEntry, type AuditActor } from './audit';

export type SaveTargetsResult = { created: number; updated: number };

/** A row the grid could not save, with the rep or distributor it belongs to. */
export class TargetDraftError extends Error {
  constructor(
    readonly subjectId: string,
    readonly reason: 'invalid_amount' | 'invalid_visits' | 'note_too_long',
  ) {
    super(`Invalid target for ${subjectId}: ${reason}`);
  }
}

/**
 * The rules look up each target's rep or distributor, and a batch may make at
 * most 20 such lookups.
 */
const BATCH_SIZE = 10;

function fieldsEqual(target: Target, fields: TargetFields): boolean {
  return (
    target.salesTarget === fields.salesTarget &&
    target.collectionTarget === fields.collectionTarget &&
    target.visitsTarget === fields.visitsTarget &&
    target.note === fields.note
  );
}

type Plan = { subject: Subject; fields: TargetFields; existing: Target | undefined };

/**
 * Saves one month of targets (action target.write). New targets are created,
 * existing ones updated; a row left empty over an existing target sets it to
 * zero, because nothing is deleted. Every row is checked first, so one bad row
 * saves nothing.
 */
export async function saveTargets(params: {
  companyId: string;
  actor: AuditActor;
  month: string;
  subjects: readonly Subject[];
  drafts: ReadonlyMap<string, TargetDraft>;
  existing: readonly Target[];
}): Promise<SaveTargetsResult> {
  const { companyId, actor, month, subjects, drafts, existing } = params;
  if (!isMonth(month)) throw new RangeError(`Invalid month: ${month}`);
  const current = new Map(existing.map((target) => [subjectIdOf(target), target]));
  const plans: Plan[] = [];
  for (const subject of subjects) {
    const draft = drafts.get(subject.id);
    if (!draft) continue;
    const read = readDraft(draft);
    if (!read.ok) throw new TargetDraftError(subject.id, read.error);
    const before = current.get(subject.id);
    const fields: TargetFields = read.empty
      ? { salesTarget: 0, collectionTarget: 0, visitsTarget: null, note: '' }
      : read.fields;
    if (before ? fieldsEqual(before, fields) : read.empty) continue;
    plans.push({ subject, fields, existing: before });
  }

  const targets = collection(db, 'companies', companyId, 'targets');
  const write = (batch: WriteBatch, plan: Plan) => {
    const ref = doc(targets, subjectTargetId(plan.subject, month));
    const { visitsTarget, ...amounts } = plan.fields;
    if (plan.existing) {
      batch.update(ref, {
        ...amounts,
        visitsTarget: visitsTarget === null ? deleteField() : visitsTarget,
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(ref, {
        ...amounts,
        ...(visitsTarget === null ? {} : { visitsTarget }),
        distributorId: plan.subject.distributorId,
        repId: plan.subject.kind === 'rep' ? plan.subject.id : '',
        month,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
    }
  };

  const result: SaveTargetsResult = { created: 0, updated: 0 };
  for (let start = 0; start < plans.length; start += BATCH_SIZE) {
    const chunk = plans.slice(start, start + BATCH_SIZE);
    const updated = chunk.filter((plan) => plan.existing).length;
    const batch = writeBatch(db);
    for (const plan of chunk) write(batch, plan);
    addAuditEntry(batch, companyId, actor, {
      what: 'target.write',
      old: {},
      new: { month, created: chunk.length - updated, updated },
    });
    await batch.commit();
    result.created += chunk.length - updated;
    result.updated += updated;
  }
  return result;
}
