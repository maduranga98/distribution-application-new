import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { linesValue, type LoadingLine } from '../lib/loading';
import type { AuditActor } from './audit';

/** The fields of a draft a client writes. They match validLoadingDraft in firestore.rules. */
export type LoadingDraftInput = {
  distributorId: string;
  date: string;
  vehicleId: string;
  repId: string;
  lines: readonly LoadingLine[];
  note: string;
};

function content(input: LoadingDraftInput) {
  return {
    date: input.date,
    distributorId: input.distributorId,
    vehicleId: input.vehicleId,
    repId: input.repId,
    lines: input.lines.map((line) => ({ ...line })),
    totalValue: linesValue(input.lines),
    note: input.note.trim(),
    updatedAt: serverTimestamp(),
  };
}

/**
 * Saves a loading as a draft: the only loading write a client makes. The
 * number, the status changes and the stock movements are done by the loading
 * functions (see loadingApi.ts). Returns the loading id.
 */
export async function saveLoadingDraft(params: {
  companyId: string;
  actor: AuditActor;
  /** The draft being edited; null to create a new one. */
  id: string | null;
  input: LoadingDraftInput;
}): Promise<string> {
  const { companyId, actor, id, input } = params;
  const loadings = collection(db, 'companies', companyId, 'loadings');
  if (id !== null) {
    await updateDoc(doc(loadings, id), content(input));
    return id;
  }
  const ref = doc(loadings);
  await setDoc(ref, {
    ...content(input),
    status: 'draft',
    loadingNo: '',
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

/** Most drafts written in one batch (Firestore allows 500 writes). */
const BATCH_SIZE = 400;

/** Creates several drafts at once ('Load all'). Returns their ids, in order. */
export async function createLoadingDrafts(params: {
  companyId: string;
  actor: AuditActor;
  drafts: readonly LoadingDraftInput[];
}): Promise<string[]> {
  const { companyId, actor, drafts } = params;
  const loadings = collection(db, 'companies', companyId, 'loadings');
  const ids: string[] = [];
  for (let start = 0; start < drafts.length; start += BATCH_SIZE) {
    const batch = writeBatch(db);
    for (const input of drafts.slice(start, start + BATCH_SIZE)) {
      const ref = doc(loadings);
      batch.set(ref, {
        ...content(input),
        status: 'draft',
        loadingNo: '',
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
      ids.push(ref.id);
    }
    await batch.commit();
  }
  return ids;
}

/** Discards a draft. Only a draft can be deleted; a posted loading is cancelled instead. */
export async function deleteLoadingDraft(companyId: string, id: string): Promise<void> {
  await deleteDoc(doc(db, 'companies', companyId, 'loadings', id));
}
