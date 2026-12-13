/**
 * What a cheque deposit slip may contain, as pure functions. deposits.ts
 * reads the payments inside a transaction, asks planDeposit, and writes the
 * answer. A deposit is all or nothing: one cheque that cannot go on the slip
 * rejects the whole request, and the offenders are named.
 */

export const MAX_DEPOSIT_CHEQUES = 100;

export type DepositCandidate = {
  /** 'customer' (a shop's cheque) or 'distributor' (a distributor's cheque to the company). */
  type: string;
  method: string;
  status: string;
  /** YYYY-MM-DD printed on the cheque, or ''. */
  chequeDate: string;
  distributorId: string;
  /** Set when the cheque is already on a slip. */
  chequeDepositId: string;
  amount: number;
  chequeNo: string;
};

export type OffenceReason =
  | 'not_found'
  | 'not_yours'
  | 'not_a_cheque'
  | 'post_dated'
  | 'banked'
  | 'bounced'
  | 'cancelled'
  | 'on_a_slip'
  | 'other_distributor';

export type Offender = { paymentId: string; reason: OffenceReason };

export type DepositPlan =
  | {
      ok: true;
      distributorId: string;
      paymentIds: string[];
      totalAmount: number;
      chequeCount: number;
    }
  | { ok: false; offenders: Offender[] };

/** Whether a cheque dated `chequeDate` may be banked on `today` (no date counts as ready). */
export function isReadyToBank(chequeDate: string, today: string): boolean {
  return chequeDate === '' || chequeDate <= today;
}

/**
 * Checks every cheque of a request. `payments` maps a payment id to what was
 * read (null when it does not exist). A distributor caller (`callerDistributorId`
 * not null) may deposit only its own shops' cheques; owners and managers may
 * deposit the cheques of one distributor per slip.
 */
export function planDeposit(input: {
  paymentIds: readonly string[];
  payments: ReadonlyMap<string, DepositCandidate | null>;
  callerDistributorId: string | null;
  today: string;
}): DepositPlan {
  const ids = [...new Set(input.paymentIds)];
  const offenders: Offender[] = [];
  const found: { id: string; payment: DepositCandidate }[] = [];

  for (const id of ids) {
    const payment = input.payments.get(id) ?? null;
    if (payment === null) {
      offenders.push({ paymentId: id, reason: 'not_found' });
      continue;
    }
    if (
      input.callerDistributorId !== null &&
      (payment.type !== 'customer' || payment.distributorId !== input.callerDistributorId)
    ) {
      offenders.push({ paymentId: id, reason: 'not_yours' });
      continue;
    }
    if (payment.method !== 'cheque') {
      offenders.push({ paymentId: id, reason: 'not_a_cheque' });
      continue;
    }
    if (payment.status === 'banked') {
      offenders.push({ paymentId: id, reason: 'banked' });
      continue;
    }
    if (payment.status === 'bounced') {
      offenders.push({ paymentId: id, reason: 'bounced' });
      continue;
    }
    if (payment.status === 'cancelled') {
      offenders.push({ paymentId: id, reason: 'cancelled' });
      continue;
    }
    if (payment.status !== 'received') {
      offenders.push({ paymentId: id, reason: 'not_a_cheque' });
      continue;
    }
    if (payment.chequeDepositId !== '') {
      offenders.push({ paymentId: id, reason: 'on_a_slip' });
      continue;
    }
    if (!isReadyToBank(payment.chequeDate, input.today)) {
      offenders.push({ paymentId: id, reason: 'post_dated' });
      continue;
    }
    found.push({ id, payment });
  }

  const distributorId = found[0]?.payment.distributorId ?? '';
  if (offenders.length === 0) {
    for (const { id, payment } of found) {
      if (payment.distributorId !== distributorId) {
        offenders.push({ paymentId: id, reason: 'other_distributor' });
      }
    }
  }
  if (offenders.length > 0) return { ok: false, offenders };

  // On the slip in cheque-date order, then by number, so a reprint is the same.
  const ordered = [...found].sort(
    (a, b) =>
      a.payment.chequeDate.localeCompare(b.payment.chequeDate) ||
      a.payment.chequeNo.localeCompare(b.payment.chequeNo) ||
      a.id.localeCompare(b.id),
  );
  return {
    ok: true,
    distributorId,
    paymentIds: ordered.map((item) => item.id),
    totalAmount: ordered.reduce((sum, item) => sum + item.payment.amount, 0),
    chequeCount: ordered.length,
  };
}
