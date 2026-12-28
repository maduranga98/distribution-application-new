import { dueDateFor, MAX_PAYMENT_TERMS_DAYS } from '../billing/calc';
import type {
  InvoiceFacts,
  InvoiceKind,
  PartyType,
  PaymentFacts,
  PaymentStatus,
} from './model';
import { balanceEffect } from './model';

/**
 * The decisions behind the balance functions, as pure functions: what a
 * payment or an invoice does to a balance and to the invoices it pays, and
 * how a bounced or cancelled payment is taken back. apply.ts reads the
 * documents, asks these, and writes the answer in one transaction.
 *
 * Money is integer cents. A balance is what the party owes; a payment lowers
 * it, a sale invoice or a distributor bill raises it, a return lowers it.
 */

export type PaymentState = 'unpaid' | 'partial' | 'paid';
export type BillStatusValue = 'issued' | 'part_paid' | 'paid';

/** Unpaid, partly paid or paid, from an invoice's total and what is paid. */
export function paymentStateOf(total: number, paid: number): PaymentState {
  if (total <= 0) return 'paid';
  if (paid <= 0) return 'unpaid';
  return paid >= total ? 'paid' : 'partial';
}

/** The status a distributor bill shows for a payment state (bills keep 'status' in step). */
export function billStatusOf(state: PaymentState): BillStatusValue {
  if (state === 'paid') return 'paid';
  return state === 'partial' ? 'part_paid' : 'issued';
}

/** Whether a payment in this status counts towards the balance. */
export function isEffective(status: PaymentStatus): boolean {
  return status === 'received' || status === 'banked';
}

const TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  received: ['banked', 'bounced', 'cancelled'],
  banked: ['bounced'],
  bounced: [],
  cancelled: [],
};

/** Whether a payment may move from one status to another. */
export function canTransition(from: PaymentStatus, to: PaymentStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** A status that takes the payment off the balance again. */
export function takesBack(status: PaymentStatus): boolean {
  return status === 'bounced' || status === 'cancelled';
}

// ----------------------------------------------------------------- invoices

/** What a payment needs to know about an invoice it is allocated to. */
export type InvoiceState = {
  exists: boolean;
  /**
   * The invoice has been through the balance functions, so its paid and due
   * amounts can be trusted. A payment for an invoice that is not ready waits.
   */
  ready: boolean;
  kind: InvoiceKind;
  partyType: PartyType;
  partyId: string;
  total: number;
  paid: number;
  cancelled: boolean;
};

export const MISSING_INVOICE: InvoiceState = {
  exists: false,
  ready: false,
  kind: 'sale',
  partyType: 'customer',
  partyId: '',
  total: 0,
  paid: 0,
  cancelled: false,
};

/** The new paid and due amounts of an invoice. */
export type InvoiceUpdate = {
  invoiceId: string;
  kind: InvoiceKind;
  paidAmount: number;
  balanceDue: number;
  paymentState: PaymentState;
};

function updateFor(invoiceId: string, state: InvoiceState, paid: number): InvoiceUpdate {
  const next = Math.min(state.total, Math.max(0, paid));
  return {
    invoiceId,
    kind: state.kind,
    paidAmount: next,
    balanceDue: state.total - next,
    paymentState: paymentStateOf(state.total, next),
  };
}

// ----------------------------------------------------------------- payments

export type AllocationPlan = {
  invoiceId: string;
  /** What the payment asked for (after the payment's own amount ran out). */
  requested: number;
  /** What was applied now, or held for an invoice that is not there yet. */
  amount: number;
  status: 'applied' | 'pending';
};

export type PaymentPlan =
  | { kind: 'reject'; reason: string }
  | { kind: 'ignore'; reason: string }
  | {
      kind: 'apply';
      /** The change to the party's balance: always the negative of the amount. */
      effect: number;
      allocations: AllocationPlan[];
      updates: InvoiceUpdate[];
      applied: number;
      pending: number;
      /** Kept on account: not allocated to any invoice. */
      unallocated: number;
    };

export type PartyState = {
  exists: boolean;
  /** The distributor a customer belongs to ('' for a distributor). */
  distributorId: string;
};

const EXPECTED_KIND: Record<PartyType, InvoiceKind> = { customer: 'sale', distributor: 'bill' };

/**
 * Plans a new payment. The whole amount lowers the party's balance. Each
 * allocation, taken in order, is clamped to what is left of the payment and to
 * what the invoice still owes; an allocation to an invoice that is not there
 * yet is kept pending and applied when the invoice arrives. An allocation to
 * an invoice of someone else, a cancelled one or a return is skipped and the
 * money stays on account.
 */
export function planPayment(input: {
  facts: PaymentFacts;
  party: PartyState;
  invoices: ReadonlyMap<string, InvoiceState>;
}): PaymentPlan {
  const { facts, party, invoices } = input;
  if (!party.exists) return { kind: 'reject', reason: 'party_missing' };
  if (facts.type === 'customer' && party.distributorId !== facts.distributorId) {
    return { kind: 'reject', reason: 'distributor_mismatch' };
  }
  if (!isEffective(facts.status)) return { kind: 'ignore', reason: 'not_effective' };

  let remaining = facts.amount;
  let applied = 0;
  let pending = 0;
  const allocations: AllocationPlan[] = [];
  const updates: InvoiceUpdate[] = [];

  for (const allocation of facts.allocations) {
    if (remaining <= 0) break;
    const want = Math.min(allocation.amount, remaining);
    const invoice = invoices.get(allocation.invoiceId) ?? MISSING_INVOICE;

    if (!invoice.exists || !invoice.ready) {
      allocations.push({
        invoiceId: allocation.invoiceId,
        requested: allocation.amount,
        amount: want,
        status: 'pending',
      });
      pending += want;
      remaining -= want;
      continue;
    }

    const usable =
      !invoice.cancelled &&
      invoice.kind === EXPECTED_KIND[facts.type] &&
      invoice.partyType === facts.type &&
      invoice.partyId === facts.partyId;
    if (!usable) continue;

    const due = Math.max(0, invoice.total - invoice.paid);
    const now = Math.min(want, due);
    if (now <= 0) continue;
    allocations.push({
      invoiceId: allocation.invoiceId,
      requested: allocation.amount,
      amount: now,
      status: 'applied',
    });
    updates.push(updateFor(allocation.invoiceId, invoice, invoice.paid + now));
    applied += now;
    remaining -= now;
  }

  return {
    kind: 'apply',
    effect: -facts.amount,
    allocations,
    updates,
    applied,
    pending,
    unallocated: facts.amount - applied - pending,
  };
}

// --------------------------------------------------------- invoice arrives

/** An allocation that was waiting for an invoice to exist. */
export type PendingAllocation = {
  id: string;
  partyType: PartyType;
  partyId: string;
  amount: number;
};

export type PendingResult = { id: string; applied: number; status: 'applied' | 'void' };

export type InvoicePlan =
  | { kind: 'reject'; reason: string }
  | { kind: 'ignore'; reason: string }
  | {
      kind: 'apply';
      /**
       * The change to the party's balance. A distributor bill is 0 here: its
       * issuing function has already put it on the distributor's balance.
       */
      effect: number;
      paidAmount: number;
      balanceDue: number;
      /** Null for a return, which is a credit and takes no payment. */
      paymentState: PaymentState | null;
      pending: PendingResult[];
      /** Dates to write when the invoice has none (a rep invoice from the field). */
      issueDate: string;
      dueDate: string;
    };

/**
 * Plans a new invoice. A sale raises the customer's balance and starts with
 * its whole total due; a return lowers it. Payments that were waiting for the
 * invoice are applied now, up to what it owes.
 */
export function planInvoice(input: {
  facts: InvoiceFacts;
  party: PartyState & { creditDays: number };
  pending: readonly PendingAllocation[];
}): InvoicePlan {
  const { facts, party } = input;
  if (facts.kind !== 'bill') {
    if (!party.exists) return { kind: 'reject', reason: 'party_missing' };
    if (party.distributorId !== facts.distributorId) {
      return { kind: 'reject', reason: 'distributor_mismatch' };
    }
  }
  if (facts.cancelled) return { kind: 'ignore', reason: 'cancelled' };

  // A distributor bill is already on the balance: the issuing function put it there.
  const effect = facts.kind === 'bill' ? 0 : balanceEffect(facts);
  const issueDate = facts.issueDate;
  let dueDate = facts.dueDate;
  if (dueDate === '' && issueDate !== '' && facts.kind === 'sale') {
    const days = Math.min(MAX_PAYMENT_TERMS_DAYS, Math.max(0, party.creditDays));
    dueDate = dueDateFor(issueDate, days);
  }

  if (facts.kind === 'return') {
    return {
      kind: 'apply',
      effect,
      paidAmount: 0,
      balanceDue: 0,
      paymentState: null,
      pending: [],
      issueDate,
      dueDate,
    };
  }

  let paid = Math.min(facts.paid, facts.total);
  const results: PendingResult[] = [];
  for (const item of input.pending) {
    const sameParty = item.partyType === facts.partyType && item.partyId === facts.partyId;
    const now = sameParty ? Math.min(item.amount, facts.total - paid) : 0;
    if (now > 0) {
      paid += now;
      results.push({ id: item.id, applied: now, status: 'applied' });
    } else {
      results.push({ id: item.id, applied: 0, status: 'void' });
    }
  }

  return {
    kind: 'apply',
    effect,
    paidAmount: paid,
    balanceDue: facts.total - paid,
    paymentState: paymentStateOf(facts.total, paid),
    pending: results,
    issueDate,
    dueDate,
  };
}

// ----------------------------------------------------------------- reversal

export type ReversalAllocation = {
  id: string;
  invoiceId: string;
  amount: number;
  status: string;
};

export type ReversalPlan = {
  /** The change to the party's balance: the opposite of what the payment did. */
  balanceDelta: number;
  /** Allocation documents to mark reversed (applied and pending ones). */
  allocationIds: string[];
  updates: InvoiceUpdate[];
};

/**
 * Plans taking a bounced or cancelled payment back: the party owes again what
 * the payment had lowered, and every invoice it paid owes its share again.
 * Pending allocations just stop waiting.
 */
export function planReversal(input: {
  effect: number;
  allocations: readonly ReversalAllocation[];
  invoices: ReadonlyMap<string, InvoiceState>;
}): ReversalPlan {
  const allocationIds: string[] = [];
  const paidNow = new Map<string, number>();
  for (const allocation of input.allocations) {
    if (allocation.status !== 'applied' && allocation.status !== 'pending') continue;
    allocationIds.push(allocation.id);
    if (allocation.status !== 'applied') continue;
    const invoice = input.invoices.get(allocation.invoiceId);
    if (!invoice || !invoice.exists || invoice.cancelled) continue;
    const base = paidNow.get(allocation.invoiceId) ?? invoice.paid;
    paidNow.set(allocation.invoiceId, Math.max(0, base - allocation.amount));
  }
  const updates: InvoiceUpdate[] = [];
  for (const [invoiceId, paid] of paidNow) {
    const invoice = input.invoices.get(invoiceId);
    if (invoice) updates.push(updateFor(invoiceId, invoice, paid));
  }
  return { balanceDelta: -input.effect, allocationIds, updates };
}
