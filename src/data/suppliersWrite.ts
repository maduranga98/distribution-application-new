import {
  collection,
  doc,
  getDocsFromServer,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  parseSupplier,
  toSupplierValues,
  type Supplier,
  type SupplierValues,
} from '../lib/purchasing';
import { diffValues } from '../lib/settings';
import { addAuditEntry, type AuditActor } from './audit';

/** Another supplier already has the name. */
export class DuplicateSupplierError extends Error {
  constructor() {
    super('Duplicate supplier name');
    this.name = 'DuplicateSupplierError';
  }
}

/** Creates a supplier, or updates `previous`, with its audit entry in one batch. */
export async function saveSupplier(params: {
  companyId: string;
  actor: AuditActor;
  previous: Supplier | null;
  values: SupplierValues;
}): Promise<void> {
  const { companyId, actor, previous, values } = params;
  const suppliers = collection(db, 'companies', companyId, 'suppliers');
  const changes = previous
    ? diffValues(toSupplierValues(previous), values)
    : { old: {}, new: { ...values } };
  if (Object.keys(changes.new).length === 0) return;

  const name = values.name.toLowerCase();
  if (!previous || previous.name.toLowerCase() !== name) {
    const all = await getDocsFromServer(suppliers);
    const taken = all.docs.some(
      (item) =>
        item.id !== previous?.id && parseSupplier(item.id, item.data()).name.toLowerCase() === name,
    );
    if (taken) throw new DuplicateSupplierError();
  }

  const ref = previous ? doc(suppliers, previous.id) : doc(suppliers);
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
    what: previous ? 'supplier.update' : 'supplier.create',
    old: changes.old,
    new: changes.new,
    extra: { supplierId: ref.id },
  });
  await batch.commit();
}
