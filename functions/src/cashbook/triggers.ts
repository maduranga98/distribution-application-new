import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { adminDb } from '../admin';
import { colomboDate } from '../closing/dates';
import { isPaymentStatus } from '../finance/model';
import { takesBack } from '../finance/plan';
import { logTrigger } from '../observe/log';
import { collectionEntry, entryId, expenseEntry, reversalEntry, type CashEntry } from './plan';
import { entryRef } from './write';

/**
 * Triggers that keep the cash book in step. Each writes one entry under a
 * deterministic id inside a transaction, so a retried or duplicated event can
 * only ever produce the one entry. They retry on failure.
 */

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function dateOf(value: unknown): string {
  return value instanceof Object && 'toDate' in value && typeof value.toDate === 'function'
    ? colomboDate((value as { toDate: () => Date }).toDate())
    : colomboDate();
}

/** Creates the entry unless it exists. Returns whether it was written. */
async function writeOnce(
  db: Firestore,
  companyId: string,
  entry: CashEntry,
  by: string,
  guard?: (tx: FirebaseFirestore.Transaction) => Promise<boolean>,
): Promise<'applied' | 'duplicate' | 'ignored'> {
  const companyRef = db.collection('companies').doc(companyId);
  const ref = entryRef(companyRef, entry);
  return db.runTransaction(async (tx) => {
    if (guard && !(await guard(tx))) return 'ignored';
    if ((await tx.get(ref)).exists) return 'duplicate';
    tx.create(ref, { ...entry, createdBy: by, createdAt: FieldValue.serverTimestamp() });
    return 'applied';
  });
}

/** A cash payment the distributor's office took becomes a collection. */
export async function applyPaymentCollection(
  companyId: string,
  paymentId: string,
  db: Firestore = adminDb(),
): Promise<'applied' | 'duplicate' | 'ignored'> {
  const paymentRef = db
    .collection('companies')
    .doc(companyId)
    .collection('payments')
    .doc(paymentId);
  const first = await paymentRef.get();
  const sketch = collectionEntry(factsOf(paymentId, first));
  if (!sketch) return 'ignored';
  // Read the payment again inside the transaction: a payment cancelled meanwhile adds nothing.
  return writeOnce(db, companyId, sketch, text(first.get('createdBy')), async (tx) => {
    const current = collectionEntry(factsOf(paymentId, await tx.get(paymentRef)));
    return current !== null;
  });
}

function factsOf(paymentId: string, snap: FirebaseFirestore.DocumentSnapshot) {
  const amount: unknown = snap.get('amount');
  return {
    paymentId,
    type: text(snap.get('type')),
    method: text(snap.get('method')),
    status: text(snap.get('status')),
    distributorId: text(snap.get('distributorId')),
    repId: text(snap.get('repId')),
    amount: typeof amount === 'number' ? amount : 0,
    date: dateOf(snap.get('createdAt')),
    note: text(snap.get('note')),
  };
}

/** A bounced or cancelled cash payment puts its collection back out, once. */
export async function applyPaymentReversal(
  companyId: string,
  paymentId: string,
  db: Firestore = adminDb(),
): Promise<'applied' | 'duplicate' | 'ignored'> {
  const companyRef = db.collection('companies').doc(companyId);
  const collectionRef = companyRef.collection('cashbook').doc(entryId('collection', paymentId));
  return db.runTransaction(async (tx) => {
    const collection = await tx.get(collectionRef);
    if (!collection.exists) return 'ignored';
    const entry: CashEntry = {
      distributorId: text(collection.get('distributorId')),
      date: text(collection.get('date')),
      kind: 'collection',
      amount: Number(collection.get('amount')),
      refType: 'payment',
      refId: paymentId,
      note: '',
    };
    const reversal = reversalEntry(entry, colomboDate(), 'Payment bounced or cancelled');
    const ref = entryRef(companyRef, reversal);
    if ((await tx.get(ref)).exists) return 'duplicate';
    tx.create(ref, { ...reversal, createdBy: 'system', createdAt: FieldValue.serverTimestamp() });
    return 'applied';
  });
}

export const onPaymentCreatedCashbook = onDocumentCreated(
  { document: 'companies/{companyId}/payments/{paymentId}', retry: true },
  async (event) => {
    const { companyId, paymentId } = event.params;
    const outcome = await applyPaymentCollection(companyId, paymentId);
    logTrigger('onPaymentCreatedCashbook', event.params, outcome);
  },
);

export const onPaymentStatusChangedCashbook = onDocumentUpdated(
  { document: 'companies/{companyId}/payments/{paymentId}', retry: true },
  async (event) => {
    const before: unknown = event.data?.before.get('status');
    const after: unknown = event.data?.after.get('status');
    if (before === after || !isPaymentStatus(after) || !takesBack(after)) return;
    const { companyId, paymentId } = event.params;
    const outcome = await applyPaymentReversal(companyId, paymentId);
    logTrigger('onPaymentStatusChangedCashbook', event.params, outcome);
  },
);

/** An expense takes its cash out of the book; a reversing expense puts it back. */
export async function applyExpense(
  companyId: string,
  expenseId: string,
  db: Firestore = adminDb(),
): Promise<'applied' | 'duplicate' | 'ignored'> {
  const snap = await db
    .collection('companies')
    .doc(companyId)
    .collection('expenses')
    .doc(expenseId)
    .get();
  if (!snap.exists) return 'ignored';
  const amount: unknown = snap.get('amount');
  const entry = expenseEntry({
    expenseId,
    distributorId: text(snap.get('distributorId')),
    amount: typeof amount === 'number' ? amount : 0,
    date: text(snap.get('date')),
    note: text(snap.get('note')),
  });
  if (!entry) return 'ignored';
  return writeOnce(db, companyId, entry, text(snap.get('createdBy')));
}

export const onExpenseCreatedCashbook = onDocumentCreated(
  { document: 'companies/{companyId}/expenses/{expenseId}', retry: true },
  async (event) => {
    const { companyId, expenseId } = event.params;
    const outcome = await applyExpense(companyId, expenseId);
    logTrigger('onExpenseCreatedCashbook', event.params, outcome);
  },
);
