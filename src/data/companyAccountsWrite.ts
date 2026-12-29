import {
  collection,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  paymentId,
  reversalId,
  type AccountType,
  type CompanyEntry,
  type ExpenseRow,
  type NewEntryKind,
  type CompanyCategory,
} from '../lib/companyAccounts';

const entries = (companyId: string) => collection(db, 'companies', companyId, 'companyEntries');

export type NewAccount = {
  name: string;
  type: AccountType;
  openingBalance: number;
  openingDate: string;
};

export async function createAccount(companyId: string, uid: string, input: NewAccount) {
  await setDoc(doc(collection(db, 'companies', companyId, 'companyAccounts')), {
    ...input,
    active: true,
    createdBy: uid,
    createdAt: serverTimestamp(),
  });
}

/** Closes an account. It keeps its history and is never deleted. */
export async function closeAccount(companyId: string, uid: string, accountId: string) {
  await updateDoc(doc(db, 'companies', companyId, 'companyAccounts', accountId), {
    active: false,
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  });
}

export type NewEntry = {
  kind: NewEntryKind;
  date: string;
  amount: number;
  accountId: string;
  toAccountId: string;
  category: CompanyCategory | '';
  payee: string;
  note: string;
  vat: number;
  dueDate: string;
};

export async function createEntry(companyId: string, uid: string, input: NewEntry) {
  await setDoc(doc(entries(companyId)), {
    ...input,
    refId: '',
    reversesId: '',
    createdBy: uid,
    createdAt: serverTimestamp(),
  });
}

/** Pays a bill that was recorded as "pay later". Its fixed id means it cannot be paid twice. */
export async function payExpense(
  companyId: string,
  uid: string,
  expense: CompanyEntry,
  accountId: string,
  date: string,
) {
  await setDoc(doc(entries(companyId), paymentId(expense.id)), {
    kind: 'payment',
    date,
    amount: expense.amount,
    accountId,
    toAccountId: '',
    category: '',
    payee: expense.payee,
    note: expense.note,
    vat: 0,
    dueDate: '',
    refId: expense.id,
    reversesId: '',
    createdBy: uid,
    createdAt: serverTimestamp(),
  });
}

function reversalOf(entry: CompanyEntry, uid: string) {
  return {
    kind: entry.kind,
    date: entry.date,
    amount: -entry.amount,
    accountId: entry.accountId,
    toAccountId: entry.toAccountId,
    category: entry.category,
    payee: entry.payee,
    note: entry.note,
    vat: entry.vat === 0 ? 0 : -entry.vat,
    dueDate: entry.dueDate,
    refId: entry.refId,
    reversesId: entry.id,
    createdBy: uid,
    createdAt: serverTimestamp(),
  };
}

export async function reverseEntry(companyId: string, uid: string, entry: CompanyEntry) {
  await setDoc(doc(entries(companyId), reversalId(entry.id)), reversalOf(entry, uid));
}

/** Reverses an expense together with the payment that settled it, if there was one. */
export async function reverseExpense(companyId: string, uid: string, expense: ExpenseRow) {
  const batch = writeBatch(db);
  batch.set(doc(entries(companyId), reversalId(expense.id)), reversalOf(expense, uid));
  if (expense.payment) {
    batch.set(
      doc(entries(companyId), reversalId(expense.payment.id)),
      reversalOf(expense.payment, uid),
    );
  }
  await batch.commit();
}
