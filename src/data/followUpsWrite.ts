import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import type { FollowUpStatus } from '../lib/followUps';

/** Adds a follow-up. `fields` come from toStoredFollowUp; the rules check the shape and the scope. */
export async function addFollowUp(
  companyId: string,
  uid: string,
  fields: Record<string, string | number>,
): Promise<string> {
  const ref = await addDoc(collection(db, 'companies', companyId, 'followUps'), {
    ...fields,
    createdBy: uid,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

/** Marks a follow-up done (or open again). Broken is set only by the daily check. */
export async function setFollowUpStatus(
  companyId: string,
  uid: string,
  id: string,
  status: Extract<FollowUpStatus, 'open' | 'done'>,
): Promise<void> {
  await updateDoc(doc(db, 'companies', companyId, 'followUps', id), {
    status,
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  });
}
