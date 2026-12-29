import {
  collection,
  doc,
  getDocsFromServer,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  parseMaterial,
  toMaterialValues,
  type Material,
  type MaterialValues,
} from '../lib/materials';
import { diffValues } from '../lib/settings';
import { addAuditEntry, type AuditActor } from './audit';

/** Another raw material already uses the code. */
export class DuplicateMaterialError extends Error {
  constructor() {
    super('Duplicate raw material code');
    this.name = 'DuplicateMaterialError';
  }
}

/** Creates a raw material, or updates `previous`, with its audit entry in one batch. */
export async function saveMaterial(params: {
  companyId: string;
  actor: AuditActor;
  previous: Material | null;
  values: MaterialValues;
}): Promise<void> {
  const { companyId, actor, previous, values } = params;
  const materials = collection(db, 'companies', companyId, 'rawMaterials');
  const changes = previous
    ? diffValues(toMaterialValues(previous), values)
    : { old: {}, new: { ...values } };
  if (Object.keys(changes.new).length === 0) return;

  if (!previous || previous.code !== values.code) {
    const all = await getDocsFromServer(materials);
    const taken = all.docs.some(
      (item) =>
        item.id !== previous?.id && parseMaterial(item.id, item.data()).code === values.code,
    );
    if (taken) throw new DuplicateMaterialError();
  }

  const ref = previous ? doc(materials, previous.id) : doc(materials);
  const batch = writeBatch(db);
  if (previous) {
    batch.update(ref, { ...changes.new, updatedAt: serverTimestamp(), updatedBy: actor.uid });
  } else {
    batch.set(ref, {
      ...values,
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
  }
  addAuditEntry(batch, companyId, actor, {
    what: previous ? 'material.update' : 'material.create',
    old: changes.old,
    new: changes.new,
    extra: { materialId: ref.id },
  });
  await batch.commit();
}
