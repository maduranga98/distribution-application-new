import { collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { ref as storageRef, uploadBytes } from 'firebase/storage';
import { db, storage } from '../firebase';
import type { ExpenseCategory } from '../lib/expenseCategories';
import { compressImage, imageExtension } from '../lib/image';

const RECEIPT_MAX_SIZE = 1600;

/**
 * Stores a receipt photo under the company, in the distributor's own folder (the
 * storage rules allow only that), and returns the path to keep on the expense.
 */
export async function uploadReceipt(params: {
  companyId: string;
  distributorId: string;
  file: File;
}): Promise<string> {
  const { companyId, distributorId, file } = params;
  const blob = await compressImage(file, RECEIPT_MAX_SIZE);
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${imageExtension(blob.type)}`;
  const path = `companies/${companyId}/expenseReceipts/${distributorId}/${name}`;
  await uploadBytes(storageRef(storage, path), blob, { contentType: blob.type });
  return path;
}

export type NewExpense = {
  distributorId: string;
  date: string;
  category: ExpenseCategory;
  /** Cents: above zero for spending, below zero for a reversing entry. */
  amount: number;
  note: string;
  vehicleId?: string;
  repId?: string;
  receiptPath?: string;
  /** The expense a negative entry reverses. */
  reversesId?: string;
};

/**
 * Creates an expense. It is create-only in the rules: an expense is never edited
 * or deleted, and the cash book entry is made by onExpenseCreatedCashbook.
 */
export async function createExpense(
  companyId: string,
  uid: string,
  input: NewExpense,
): Promise<string> {
  const ref = doc(collection(db, 'companies', companyId, 'expenses'));
  await setDoc(ref, {
    distributorId: input.distributorId,
    date: input.date,
    category: input.category,
    amount: input.amount,
    note: input.note,
    ...(input.vehicleId ? { vehicleId: input.vehicleId } : {}),
    ...(input.repId ? { repId: input.repId } : {}),
    ...(input.receiptPath ? { receiptPath: input.receiptPath } : {}),
    ...(input.reversesId ? { reversesId: input.reversesId } : {}),
    createdBy: uid,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}
