import { AggregateField, FieldValue, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { parseInput } from '../auth/schemas';
import { isDateString, colomboDate } from '../closing/dates';
import { bankDepositSchema, closeDaySchema } from './schemas';
import { bankDepositEntry, cashDifference, closingCash } from './plan';
import { createEntry, entryRef } from './write';

/**
 * Cash book callables. Only a distributor records cash: the distributor id is
 * the caller's own claim, never taken from the request. Owners and managers read
 * the book but do not write it.
 */

export type DepositResult = { entryId: string; alreadyDone: boolean };
export type CloseDayResult = {
  date: string;
  opening: number;
  closing: number;
  counted: number;
  difference: number;
};

function authorize(caller: Caller): string {
  if (caller.role !== 'distributor' || !caller.distributorId) {
    throw new HttpsError('permission-denied', 'Only a distributor can record cash.');
  }
  return caller.distributorId;
}

function notFuture(date: string): void {
  if (!isDateString(date)) throw new HttpsError('invalid-argument', 'That date is not valid.');
  if (date > colomboDate()) {
    throw new HttpsError('invalid-argument', 'The date cannot be in the future.', {
      code: 'future_date',
    });
  }
}

/** recordBankDeposit: cash taken to the bank leaves the book. Repeating the same requestId changes nothing. */
export async function runRecordBankDeposit(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<DepositResult> {
  const distributorId = authorize(caller);
  const input = parseInput(bankDepositSchema, data);
  notFuture(input.date);
  const entry = bankDepositEntry({
    depositId: input.requestId,
    distributorId,
    amount: input.amount,
    date: input.date,
    bank: input.bank,
    reference: input.reference,
  });
  if (!entry) throw new HttpsError('invalid-argument', 'Enter an amount above zero.');
  const companyRef = db.collection('companies').doc(caller.companyId);

  return db.runTransaction(async (tx) => {
    const ref = entryRef(companyRef, entry);
    const snap = await tx.get(ref);
    if (snap.exists) {
      if (snap.get('distributorId') !== distributorId) {
        throw new HttpsError('permission-denied', 'That request id belongs to someone else.');
      }
      return { entryId: ref.id, alreadyDone: true };
    }
    createEntry(tx, companyRef, entry, caller.uid);
    return { entryId: ref.id, alreadyDone: false };
  });
}

async function sumBefore(db: Firestore, companyId: string, distributorId: string, date: string) {
  const snap = await db
    .collection('companies')
    .doc(companyId)
    .collection('cashbook')
    .where('distributorId', '==', distributorId)
    .where('date', '<', date)
    .aggregate({ total: AggregateField.sum('amount') })
    .get();
  return snap.data().total ?? 0;
}

async function sumOn(db: Firestore, companyId: string, distributorId: string, date: string) {
  const snap = await db
    .collection('companies')
    .doc(companyId)
    .collection('cashbook')
    .where('distributorId', '==', distributorId)
    .where('date', '==', date)
    .get();
  return snap.docs.map((doc) => {
    const amount: unknown = doc.get('amount');
    return typeof amount === 'number' ? amount : 0;
  });
}

/**
 * closeCashDay: records the cash counted for a day against the book's closing
 * cash. A difference is recorded, never blocked. A day can be counted again; the
 * latest count replaces the record.
 */
export async function runCloseCashDay(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<CloseDayResult> {
  const distributorId = authorize(caller);
  const input = parseInput(closeDaySchema, data);
  notFuture(input.date);

  const opening = await sumBefore(db, caller.companyId, distributorId, input.date);
  const closing = closingCash(
    opening,
    await sumOn(db, caller.companyId, distributorId, input.date),
  );
  const difference = cashDifference(closing, input.counted);

  await db
    .collection('companies')
    .doc(caller.companyId)
    .collection('dayCashCloses')
    .doc(`${distributorId}_${input.date}`)
    .set({
      distributorId,
      date: input.date,
      opening,
      closing,
      counted: input.counted,
      difference,
      closedBy: caller.uid,
      closedAt: FieldValue.serverTimestamp(),
    });
  return { date: input.date, opening, closing, counted: input.counted, difference };
}
