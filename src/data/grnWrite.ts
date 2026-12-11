import { collection, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import type { GrnFormValues, GrnItem } from '../lib/grn';
import type { AuditActor } from './audit';

/**
 * Saves a GRN as a draft: the only GRN write a client makes. The number, the
 * status changes, the receipt and the stock movements are done by the GRN
 * functions (see grnApi.ts). The fields match validGrnDraft in firestore.rules.
 * Returns the GRN id.
 */
export async function saveGrnDraft(params: {
  companyId: string;
  actor: AuditActor;
  /** The draft being edited; null to create a new one. */
  id: string | null;
  values: GrnFormValues;
  items: readonly GrnItem[];
}): Promise<string> {
  const { companyId, actor, id, values, items } = params;
  const grns = collection(db, 'companies', companyId, 'grns');
  const content = {
    distributorId: values.distributorId,
    fromStoreId: values.fromStoreId,
    items: [...items],
    notes: values.notes.trim(),
    vehicleNo: values.vehicleNo.trim(),
    driverName: values.driverName.trim(),
    updatedAt: serverTimestamp(),
  };

  if (id !== null) {
    await updateDoc(doc(grns, id), content);
    return id;
  }
  const ref = doc(grns);
  await setDoc(ref, {
    ...content,
    status: 'draft',
    createdBy: actor.uid,
    createdByName: actor.displayName || actor.email || '',
    createdAt: serverTimestamp(),
  });
  return ref.id;
}
