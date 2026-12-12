import {
  FieldValue,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { adminDb } from '../admin';
import { counterRef, formatDocumentNumber, nextCounterValue } from '../auth/counter';
import { intOr, textOf } from '../billing/plan';
import {
  financeRefs,
  isSafeId,
  partyKey,
  readAdjustment,
  readInvoice,
  readPayment,
  type FinanceRefs,
  type InvoiceFacts,
  type MarkerKind,
  type MarkerSubtype,
  type MarkerStatus,
  type PartyType,
  type Rejected,
} from './model';
import {
  billStatusOf,
  isEffective,
  MISSING_INVOICE,
  planInvoice,
  planPayment,
  planReversal,
  type InvoiceState,
  type InvoiceUpdate,
  type PendingAllocation,
} from './plan';

/**
 * The transactional appliers behind the finance triggers. Each one reads
 * everything it needs, decides with the pure planners in plan.ts and writes the
 * result, all in one transaction, once.
 *
 * "Once" comes from a processed marker, companies/{id}/financeProcessed/{pay|inv|adj}_{sourceId},
 * created in the same transaction as the effect. A retried or duplicate event
 * finds the marker and does nothing, so a balance can never be counted twice.
 * Markers also record what was applied (effect) and whether it was taken back
 * (reversed), which is what the recalculation and the nightly check read.
 */

export type ApplyStatus = 'applied' | 'ignored' | 'rejected' | 'duplicate' | 'missing';
export type ApplyResult = { status: ApplyStatus; effect: number; reason: string };

const RECEIPT_COUNTER = 'receipt';
const RECEIPT_PREFIX = 'RC';

function result(status: ApplyStatus, effect = 0, reason = ''): ApplyResult {
  return { status, effect, reason };
}

export type MarkerInput = {
  kind: MarkerKind;
  subtype: MarkerSubtype;
  sourceId: string;
  partyType: PartyType | '';
  partyId: string;
  distributorId?: string;
  status: MarkerStatus;
  reason?: string;
  effect?: number;
};

export function markerFields(input: MarkerInput): Record<string, unknown> {
  return {
    kind: input.kind,
    subtype: input.subtype,
    sourceId: input.sourceId,
    partyType: input.partyType,
    partyId: input.partyId,
    partyKey: input.partyType !== '' && input.partyId !== '' ? partyKey(input.partyType, input.partyId) : '',
    distributorId: input.distributorId ?? '',
    status: input.status,
    reason: input.reason ?? '',
    effect: input.effect ?? 0,
    reversed: false,
    reversalEffect: 0,
    at: FieldValue.serverTimestamp(),
  };
}

function rejection(kind: MarkerKind, subtype: MarkerSubtype, sourceId: string, rejected: Rejected) {
  return markerFields({
    kind,
    subtype,
    sourceId,
    partyType: rejected.partyType,
    partyId: rejected.partyId,
    status: 'rejected',
    reason: rejected.reason,
  });
}

function invoiceFields(update: InvoiceUpdate): Record<string, unknown> {
  return {
    paidAmount: update.paidAmount,
    balanceDue: update.balanceDue,
    paymentStatus: update.paymentState,
    ...(update.kind === 'bill' ? { status: billStatusOf(update.paymentState) } : {}),
    updatedAt: FieldValue.serverTimestamp(),
  };
}

/** What a payment needs from an invoice document it is allocated to. */
function invoiceState(snap: DocumentSnapshot, marker: DocumentSnapshot): InvoiceState {
  if (!snap.exists) return MISSING_INVOICE;
  const parsed = readInvoice(snap.data());
  if (parsed === null || !parsed.ok) return { ...MISSING_INVOICE, exists: true, ready: true, cancelled: true };
  const facts = parsed.facts;
  return {
    exists: true,
    // A distributor bill is complete the moment issueBill writes it.
    ready: facts.kind === 'bill' || marker.get('status') === 'applied',
    kind: facts.kind,
    partyType: facts.partyType,
    partyId: facts.partyId,
    total: facts.total,
    paid: Math.min(facts.paid, facts.total),
    cancelled: facts.cancelled,
  };
}

async function getAll(tx: Transaction, refs: readonly DocumentReference[]) {
  return refs.length === 0 ? [] : tx.getAll(...refs);
}

// ----------------------------------------------------------------- payments

/**
 * Applies a new payment: lowers the party's balance by the whole amount,
 * records how it was shared out over invoices (paymentAllocations), updates
 * each invoice's paid and due amounts, and gives the payment its receipt
 * number. Allocations to invoices that are not there yet are kept pending.
 */
export async function applyPayment(
  companyId: string,
  paymentId: string,
  db: Firestore = adminDb(),
): Promise<ApplyResult> {
  if (!isSafeId(paymentId)) throw new Error('paymentId is invalid');
  const refs = financeRefs(companyId, db);

  return db.runTransaction(async (tx): Promise<ApplyResult> => {
    const markerRef = refs.marker('payment', paymentId);
    const paymentRef = refs.payment(paymentId);
    const [marker, payment] = await Promise.all([tx.get(markerRef), tx.get(paymentRef)]);
    if (marker.exists) return result('duplicate');
    if (!payment.exists) return result('missing');

    const parsed = readPayment(payment.data());
    if (!parsed.ok) {
      tx.create(markerRef, rejection('payment', 'payment', paymentId, parsed));
      return result('rejected', 0, parsed.reason);
    }
    const { facts } = parsed;

    const partyRef = refs.party(facts.type, facts.partyId);
    const invoiceRefs = facts.allocations.map((a) => refs.invoice(a.invoiceId));
    const invoiceMarkerRefs = facts.allocations.map((a) => refs.marker('invoice', a.invoiceId));
    const counter = counterRef(companyId, RECEIPT_COUNTER, db);
    const needsNumber = textOf(payment.get('receiptNo')) === '';

    const [party, invoiceSnaps, invoiceMarkers, counterSnap] = await Promise.all([
      tx.get(partyRef),
      getAll(tx, invoiceRefs),
      getAll(tx, invoiceMarkerRefs),
      needsNumber ? tx.get(counter) : Promise.resolve(null),
    ]);

    const invoices = new Map<string, InvoiceState>();
    facts.allocations.forEach((allocation, index) => {
      const snap = invoiceSnaps[index];
      const mark = invoiceMarkers[index];
      if (snap && mark) invoices.set(allocation.invoiceId, invoiceState(snap, mark));
    });

    const plan = planPayment({
      facts,
      party: { exists: party.exists, distributorId: textOf(party.get('distributorId')) },
      invoices,
    });

    const base = {
      kind: 'payment',
      subtype: 'payment',
      sourceId: paymentId,
      partyType: facts.type,
      partyId: facts.partyId,
      distributorId: facts.distributorId,
    } as const;

    if (plan.kind === 'reject') {
      tx.create(markerRef, markerFields({ ...base, status: 'rejected', reason: plan.reason }));
      return result('rejected', 0, plan.reason);
    }
    if (plan.kind === 'ignore') {
      tx.create(markerRef, markerFields({ ...base, status: 'ignored', reason: plan.reason }));
      return result('ignored', 0, plan.reason);
    }

    tx.create(markerRef, markerFields({ ...base, status: 'applied', effect: plan.effect }));
    tx.update(partyRef, {
      balance: intOr(party.get('balance'), 0) + plan.effect,
      balanceUpdatedAt: FieldValue.serverTimestamp(),
    });

    const reference = facts.reference || facts.chequeNo;
    for (const allocation of plan.allocations) {
      tx.set(refs.allocation(`${paymentId}_${allocation.invoiceId}`), {
        paymentId,
        billId: allocation.invoiceId,
        invoiceId: allocation.invoiceId,
        partyType: facts.type,
        partyId: facts.partyId,
        distributorId: facts.distributorId,
        amount: allocation.amount,
        requested: allocation.requested,
        status: allocation.status,
        method: facts.method,
        reference,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    for (const update of plan.updates) {
      tx.update(refs.invoice(update.invoiceId), invoiceFields(update));
    }

    // The shares of the payment live in paymentAllocations (they change when a
    // waiting allocation is applied), so the payment itself only gets its number.
    const derived: Record<string, unknown> = { processedAt: FieldValue.serverTimestamp() };
    if (needsNumber && counterSnap) {
      const value = nextCounterValue(counterSnap);
      tx.set(counter, { value }, { merge: true });
      derived.receiptNo = formatDocumentNumber(RECEIPT_PREFIX, value);
    }
    tx.update(paymentRef, derived);
    return result('applied', plan.effect);
  });
}

// ----------------------------------------------------------------- invoices

function readCreditDays(party: DocumentSnapshot): number {
  return Math.max(0, intOr(party.get('creditDays'), 0));
}

/**
 * Applies a new invoice. A rep sale raises the customer's balance and a return
 * lowers it; the invoice starts with its whole total due, less any payment that
 * was waiting for it. A distributor bill already changed the distributor's
 * balance when it was issued (that must happen with the credit check), so here
 * it only picks up payments that were waiting and gets its marker.
 */
export async function applyInvoice(
  companyId: string,
  invoiceId: string,
  db: Firestore = adminDb(),
): Promise<ApplyResult> {
  if (!isSafeId(invoiceId)) throw new Error('invoiceId is invalid');
  const refs = financeRefs(companyId, db);

  return db.runTransaction(async (tx): Promise<ApplyResult> => {
    const markerRef = refs.marker('invoice', invoiceId);
    const invoiceRef = refs.invoice(invoiceId);
    const [marker, invoice] = await Promise.all([tx.get(markerRef), tx.get(invoiceRef)]);
    if (marker.exists) return result('duplicate');
    if (!invoice.exists) return result('missing');

    const parsed = readInvoice(invoice.data());
    if (parsed === null) return result('ignored', 0, 'not_a_balance_invoice');
    const rawType: unknown = invoice.get('type');
    const subtype: MarkerSubtype =
      rawType === 'distributor_sale' ? 'bill' : rawType === 'return' ? 'return' : 'sale';
    if (!parsed.ok) {
      tx.create(markerRef, rejection('invoice', subtype, invoiceId, parsed));
      return result('rejected', 0, parsed.reason);
    }
    const facts: InvoiceFacts = parsed.facts;

    const partyRef = refs.party(facts.partyType, facts.partyId);
    const pendingQuery = refs.company
      .collection('paymentAllocations')
      .where('billId', '==', invoiceId)
      .where('status', '==', 'pending');
    const [party, pendingSnap] = await Promise.all([tx.get(partyRef), tx.get(pendingQuery)]);

    const pending: PendingAllocation[] = pendingSnap.docs.map((doc) => ({
      id: doc.id,
      partyType: doc.get('partyType') === 'distributor' ? 'distributor' : 'customer',
      partyId: textOf(doc.get('partyId')),
      amount: Math.max(0, intOr(doc.get('amount'), 0)),
    }));

    const plan = planInvoice({
      facts,
      party: {
        exists: party.exists,
        distributorId: textOf(party.get('distributorId')),
        creditDays: readCreditDays(party),
      },
      pending,
    });

    const base = {
      kind: 'invoice',
      subtype,
      sourceId: invoiceId,
      partyType: facts.partyType,
      partyId: facts.partyId,
      distributorId: facts.distributorId,
    } as const;

    if (plan.kind === 'reject') {
      tx.create(markerRef, markerFields({ ...base, status: 'rejected', reason: plan.reason }));
      return result('rejected', 0, plan.reason);
    }
    if (plan.kind === 'ignore') {
      tx.create(markerRef, markerFields({ ...base, status: 'ignored', reason: plan.reason }));
      return result('ignored', 0, plan.reason);
    }

    tx.create(markerRef, markerFields({ ...base, status: 'applied', effect: plan.effect }));

    if (plan.effect !== 0 && party.exists) {
      const patch: Record<string, unknown> = {
        balance: intOr(party.get('balance'), 0) + plan.effect,
        balanceUpdatedAt: FieldValue.serverTimestamp(),
      };
      if (facts.kind === 'sale') patch.lastBillAt = invoice.get('createdAt') ?? FieldValue.serverTimestamp();
      tx.update(partyRef, patch);
    }

    const fields: Record<string, unknown> = {
      paidAmount: plan.paidAmount,
      balanceDue: plan.balanceDue,
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (plan.paymentState !== null) fields.paymentStatus = plan.paymentState;
    if (facts.kind === 'bill' && plan.paymentState !== null) {
      fields.status = billStatusOf(plan.paymentState);
    }
    if (facts.kind !== 'bill') {
      if (plan.issueDate !== '' && textOf(invoice.get('issueDate')) === '') fields.issueDate = plan.issueDate;
      if (plan.dueDate !== '' && facts.dueDate === '') fields.dueDate = plan.dueDate;
    }
    tx.update(invoiceRef, fields);

    for (const item of plan.pending) {
      tx.update(refs.allocation(item.id), {
        status: item.status,
        amount: item.applied,
        appliedAt: FieldValue.serverTimestamp(),
      });
    }
    return result('applied', plan.effect);
  });
}

// ------------------------------------------------------------- adjustments

/**
 * Applies a balance adjustment (an opening balance or a manual one) to the
 * party's balance, and writes the audit log entry for it. An adjustment whose
 * distributor is not the customer's own is rejected.
 */
export async function applyAdjustment(
  companyId: string,
  adjustmentId: string,
  db: Firestore = adminDb(),
): Promise<ApplyResult> {
  if (!isSafeId(adjustmentId)) throw new Error('adjustmentId is invalid');
  const refs = financeRefs(companyId, db);

  return db.runTransaction(async (tx): Promise<ApplyResult> => {
    const markerRef = refs.marker('adjustment', adjustmentId);
    const adjustmentRef = refs.adjustment(adjustmentId);
    const [marker, adjustment] = await Promise.all([tx.get(markerRef), tx.get(adjustmentRef)]);
    if (marker.exists) return result('duplicate');
    if (!adjustment.exists) return result('missing');

    const parsed = readAdjustment(adjustment.data());
    if (!parsed.ok) {
      tx.create(markerRef, rejection('adjustment', 'adjustment', adjustmentId, parsed));
      return result('rejected', 0, parsed.reason);
    }
    const { facts } = parsed;
    const createdBy = textOf(adjustment.get('createdBy'));

    const partyRef = refs.party(facts.partyType, facts.partyId);
    const userRef = refs.company.collection('users').doc(isSafeId(createdBy) ? createdBy : '_');
    const [party, user] = await Promise.all([tx.get(partyRef), tx.get(userRef)]);

    const base = {
      kind: 'adjustment',
      subtype: 'adjustment',
      sourceId: adjustmentId,
      partyType: facts.partyType,
      partyId: facts.partyId,
      distributorId: facts.distributorId,
    } as const;

    let problem = '';
    if (!party.exists) problem = 'party_missing';
    else if (facts.partyType === 'customer' && textOf(party.get('distributorId')) !== facts.distributorId) {
      problem = 'distributor_mismatch';
    }
    if (problem !== '') {
      tx.create(markerRef, markerFields({ ...base, status: 'rejected', reason: problem }));
      return result('rejected', 0, problem);
    }

    const before = intOr(party.get('balance'), 0);
    const after = before + facts.amount;
    tx.create(markerRef, markerFields({ ...base, status: 'applied', effect: facts.amount }));
    tx.update(partyRef, { balance: after, balanceUpdatedAt: FieldValue.serverTimestamp() });
    tx.create(refs.audit(`adj_${adjustmentId}`), {
      at: FieldValue.serverTimestamp(),
      what: 'balance.adjust',
      who: { uid: createdBy, role: textOf(user.get('role')) },
      old: { balance: before },
      new: {
        balance: after,
        amount: facts.amount,
        type: facts.type,
        reason: facts.reason,
      },
      partyType: facts.partyType,
      partyId: facts.partyId,
      distributorId: facts.distributorId,
      adjustmentId,
    });
    return result('applied', facts.amount);
  });
}

// ----------------------------------------------------------------- reversal

export type ReverseStatus = 'reversed' | 'duplicate' | 'not_applied' | 'not_reversible' | 'missing';

/**
 * Takes a bounced or cancelled payment off again, exactly once: the party owes
 * what the payment had lowered, and each invoice it paid owes its share. The
 * reversal is recorded on the payment's marker in the same transaction, so a
 * retried event finds it done. A payment that was never applied (its create
 * event has not run, or it was ignored) has nothing to take back.
 */
export async function reversePayment(
  companyId: string,
  paymentId: string,
  db: Firestore = adminDb(),
): Promise<{ status: ReverseStatus; effect: number }> {
  if (!isSafeId(paymentId)) throw new Error('paymentId is invalid');
  const refs: FinanceRefs = financeRefs(companyId, db);

  return db.runTransaction(async (tx) => {
    const markerRef = refs.marker('payment', paymentId);
    const paymentRef = refs.payment(paymentId);
    const [marker, payment] = await Promise.all([tx.get(markerRef), tx.get(paymentRef)]);
    if (!payment.exists) return { status: 'missing' as const, effect: 0 };
    if (!marker.exists || marker.get('status') !== 'applied') {
      return { status: 'not_applied' as const, effect: 0 };
    }
    if (marker.get('reversed') === true) return { status: 'duplicate' as const, effect: 0 };

    const parsed = readPayment(payment.data());
    if (!parsed.ok || isEffective(parsed.facts.status)) {
      return { status: 'not_reversible' as const, effect: 0 };
    }
    const { facts } = parsed;
    const effect = intOr(marker.get('effect'), 0);

    const partyRef = refs.party(facts.type, facts.partyId);
    const allocationQuery = refs.company
      .collection('paymentAllocations')
      .where('paymentId', '==', paymentId);
    const [party, allocationSnap] = await Promise.all([tx.get(partyRef), tx.get(allocationQuery)]);

    const allocations = allocationSnap.docs.map((doc) => ({
      id: doc.id,
      invoiceId: textOf(doc.get('invoiceId')) || textOf(doc.get('billId')),
      amount: Math.max(0, intOr(doc.get('amount'), 0)),
      status: textOf(doc.get('status')),
    }));
    const appliedIds = [
      ...new Set(allocations.filter((a) => a.status === 'applied' && isSafeId(a.invoiceId)).map((a) => a.invoiceId)),
    ];
    const invoiceSnaps = await getAll(
      tx,
      appliedIds.map((id) => refs.invoice(id)),
    );
    const invoices = new Map<string, InvoiceState>();
    appliedIds.forEach((id, index) => {
      const snap = invoiceSnaps[index];
      if (snap) {
        invoices.set(id, {
          ...invoiceState(snap, snap),
          ready: true,
        });
      }
    });

    const plan = planReversal({ effect, allocations, invoices });

    tx.update(markerRef, {
      reversed: true,
      reversalEffect: plan.balanceDelta,
      reversedAt: FieldValue.serverTimestamp(),
      reversedStatus: facts.status,
    });
    if (party.exists) {
      tx.update(partyRef, {
        balance: intOr(party.get('balance'), 0) + plan.balanceDelta,
        balanceUpdatedAt: FieldValue.serverTimestamp(),
      });
    }
    for (const id of plan.allocationIds) {
      tx.update(refs.allocation(id), {
        status: 'reversed',
        reversedAt: FieldValue.serverTimestamp(),
      });
    }
    for (const update of plan.updates) {
      tx.update(refs.invoice(update.invoiceId), invoiceFields(update));
    }
    tx.update(paymentRef, { reversedAt: FieldValue.serverTimestamp() });
    return { status: 'reversed' as const, effect: plan.balanceDelta };
  });
}
