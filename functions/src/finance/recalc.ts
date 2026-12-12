import {
  FieldValue,
  type Firestore,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { intOr } from '../billing/plan';
import { applyAdjustment, applyInvoice, applyPayment } from './apply';
import { foldBalance, type FoldResult, type MarkerView } from './fold';
import {
  SAFE_ID,
  financeRefs,
  markerId,
  partyKey,
  type FinanceRefs,
  type PartyType,
} from './model';

/** Reads a query; a transaction passes tx.get so the reads are locked. */
export type QueryReader = (query: Query) => Promise<QuerySnapshot>;

export type PartySources = {
  invoices: { id: string; data: Record<string, unknown> }[];
  payments: { id: string; data: Record<string, unknown> }[];
  adjustments: { id: string; data: Record<string, unknown> }[];
  markers: Map<string, MarkerView>;
};

function plain(docs: readonly QueryDocumentSnapshot[]): { id: string; data: Record<string, unknown> }[] {
  return docs.map((doc) => ({ id: doc.id, data: doc.data() }));
}

/**
 * Reads the source documents and markers of one party. Only the fields the
 * fold needs are fetched (bills carry long item lists).
 */
export async function readPartySources(
  refs: FinanceRefs,
  partyType: PartyType,
  partyId: string,
  read: QueryReader,
): Promise<PartySources> {
  const company = refs.company;
  const invoices =
    partyType === 'customer'
      ? company.collection('invoices').where('customerId', '==', partyId)
      : company
          .collection('invoices')
          .where('distributorId', '==', partyId)
          .where('type', '==', 'distributor_sale');
  const payments = company
    .collection('payments')
    .where('type', '==', partyType)
    .where('partyId', '==', partyId);
  const adjustments =
    partyType === 'customer'
      ? company.collection('balanceAdjustments').where('customerId', '==', partyId)
      : company
          .collection('balanceAdjustments')
          .where('partyType', '==', 'distributor')
          .where('partyId', '==', partyId);
  const markers = company
    .collection('financeProcessed')
    .where('partyKey', '==', partyKey(partyType, partyId));

  const [invoiceSnap, paymentSnap, adjustmentSnap, markerSnap] = await Promise.all([
    read(
      invoices.select('type', 'status', 'total', 'totals', 'customerId', 'distributorId', 'paidAmount'),
    ),
    read(payments.select('type', 'status', 'amount', 'method', 'partyId', 'distributorId')),
    read(
      adjustments.select('type', 'amount', 'partyType', 'partyId', 'customerId', 'distributorId'),
    ),
    read(markers),
  ]);

  const markerViews = new Map<string, MarkerView>();
  for (const doc of markerSnap.docs) {
    markerViews.set(doc.id, {
      status: String(doc.get('status') ?? ''),
      reversed: doc.get('reversed') === true,
      effect: intOr(doc.get('effect'), 0),
      reversalEffect: intOr(doc.get('reversalEffect'), 0),
    });
  }
  return {
    invoices: plain(invoiceSnap.docs),
    payments: plain(paymentSnap.docs),
    adjustments: plain(adjustmentSnap.docs),
    markers: markerViews,
  };
}

/** Folds a party's sources into the balance it should have. */
export async function expectedBalance(
  refs: FinanceRefs,
  partyType: PartyType,
  partyId: string,
  read: QueryReader,
): Promise<FoldResult> {
  return foldBalance(await readPartySources(refs, partyType, partyId, read));
}

/**
 * Applies every source document of the party that has no marker yet, using the
 * same appliers as the triggers (so each is idempotent and safe beside a
 * trigger that is running at the same moment). Invoices go first so payments
 * that were waiting for them find them. Returns how many were applied.
 */
async function catchUp(
  companyId: string,
  refs: FinanceRefs,
  partyType: PartyType,
  partyId: string,
  db: Firestore,
): Promise<number> {
  const sources = await readPartySources(refs, partyType, partyId, (query) => query.get());
  let applied = 0;
  const run = async (status: Promise<{ status: string }>): Promise<void> => {
    if ((await status).status === 'applied') applied += 1;
  };
  for (const { id } of sources.invoices) {
    if (!sources.markers.has(markerId('invoice', id))) await run(applyInvoice(companyId, id, db));
  }
  for (const { id } of sources.payments) {
    if (!sources.markers.has(markerId('payment', id))) await run(applyPayment(companyId, id, db));
  }
  for (const { id } of sources.adjustments) {
    if (!sources.markers.has(markerId('adjustment', id))) {
      await run(applyAdjustment(companyId, id, db));
    }
  }
  return applied;
}

export type RecalcResult = {
  partyType: PartyType;
  partyId: string;
  before: number;
  after: number;
  corrected: boolean;
  /** Documents that were still waiting for their trigger and were applied first. */
  caughtUp: number;
  /** Documents that arrived while rebuilding and are left to their trigger. */
  unprocessed: number;
  /** Markers whose recorded effect differs from their source document. */
  mismatches: number;
};

/**
 * Rebuilds one party's balance from its source documents: applies anything
 * that was missed, then, in one transaction that locks everything it reads,
 * works out what the balance should be and corrects the stored one. A trigger
 * that runs during the rebuild either finishes first (and is counted) or waits
 * for it (and is applied on top), never twice. The correction is audited.
 */
export async function rebuildPartyBalance(
  companyId: string,
  partyType: PartyType,
  partyId: string,
  actor: { uid: string; role: string } | null,
  db: Firestore = adminDb(),
): Promise<RecalcResult> {
  const refs = financeRefs(companyId, db);
  const partyRef = refs.party(partyType, partyId);
  const exists = (await partyRef.get()).exists;
  if (!exists) throw new HttpsError('not-found', 'The customer or distributor was not found.');

  const caughtUp = await catchUp(companyId, refs, partyType, partyId, db);

  return db.runTransaction(async (tx) => {
    const party = await tx.get(partyRef);
    const fold = await expectedBalance(refs, partyType, partyId, (query) => tx.get(query));
    const before = intOr(party.get('balance'), 0);
    const corrected = before !== fold.balance;
    if (corrected) {
      tx.update(partyRef, { balance: fold.balance, balanceUpdatedAt: FieldValue.serverTimestamp() });
      tx.create(refs.audit(), {
        at: FieldValue.serverTimestamp(),
        what: 'balance.recalc',
        who: { uid: actor?.uid ?? 'system', role: actor?.role ?? 'system' },
        old: { balance: before },
        new: { balance: fold.balance },
        partyType,
        partyId,
        distributorId: partyType === 'distributor' ? partyId : String(party.get('distributorId') ?? ''),
      });
    }
    return {
      partyType,
      partyId,
      before,
      after: fold.balance,
      corrected,
      caughtUp,
      unprocessed: fold.unprocessed,
      mismatches: fold.mismatches,
    };
  });
}

const recalcSchema = z.object({
  partyType: z.enum(['customer', 'distributor']),
  partyId: z.string().regex(SAFE_ID),
});

/** The recalcPartyBalance callable: owners only; the company comes from the caller's claims. */
export async function runRecalcPartyBalance(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<RecalcResult> {
  if (caller.role !== 'owner') {
    throw new HttpsError('permission-denied', 'Only the owner can recalculate a balance.', {
      code: 'forbidden',
    });
  }
  const parsed = recalcSchema.safeParse(data);
  if (!parsed.success) {
    throw new HttpsError('invalid-argument', 'Choose a customer or a distributor.', {
      code: 'invalid_party',
    });
  }
  return rebuildPartyBalance(
    caller.companyId,
    parsed.data.partyType,
    parsed.data.partyId,
    { uid: caller.uid, role: caller.role },
    db,
  );
}
