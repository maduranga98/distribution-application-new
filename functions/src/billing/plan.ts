import {
  canOverrideCredit,
  checkCredit,
  computeBill,
  dueDateFor,
  MAX_PAYMENT_TERMS_DAYS,
  type BillCalcError,
  type BillInputLine,
  type BillLine,
  type BillTotals,
  type CreditCheck,
  type CreditMode,
} from './calc';

/**
 * The decisions behind issuing and cancelling a bill, as pure functions: what
 * is stored, whether the credit limit allows it, who may cancel. issue.ts and
 * cancel.ts read the documents, ask these, and write the answer.
 */

export const BILL_TYPE = 'distributor_sale';
export const DEFAULT_VAT_RATE = 18;
export const DEFAULT_PAYMENT_TERMS_DAYS = 30;

export type BillStatus = 'issued' | 'part_paid' | 'paid' | 'cancelled';

export function intOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : fallback;
}

export function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export type PlanDistributor = {
  name: string;
  active: boolean;
  /** Outstanding balance in cents (derived, kept by the functions). */
  balance: number;
  /** 0 means no limit. */
  creditLimit: number;
  tradeDiscountPercent: number;
  paymentTermsDays: number | null;
};

export type PlanSettings = {
  vatRate: number;
  defaultPaymentTermsDays: number;
  creditLimitMode: CreditMode;
};

/** Reads the settings a bill needs from a company document's `settings` map, tolerantly. */
export function readPlanSettings(settings: unknown): PlanSettings {
  const source =
    typeof settings === 'object' && settings !== null ? (settings as Record<string, unknown>) : {};
  const vatRate = intOr(source.vatRate, DEFAULT_VAT_RATE);
  const terms = intOr(source.defaultPaymentTermsDays, DEFAULT_PAYMENT_TERMS_DAYS);
  return {
    vatRate: vatRate >= 0 && vatRate <= 100 ? vatRate : DEFAULT_VAT_RATE,
    defaultPaymentTermsDays:
      terms >= 0 && terms <= MAX_PAYMENT_TERMS_DAYS ? terms : DEFAULT_PAYMENT_TERMS_DAYS,
    creditLimitMode: source.creditLimitMode === 'block' ? 'block' : 'warn',
  };
}

/** Reads a distributor document's data into what a bill needs, tolerantly. */
export function readPlanDistributor(data: Record<string, unknown> | undefined): PlanDistributor {
  const source = data ?? {};
  const percent = intOr(source.tradeDiscountPercent, 0);
  const terms = intOr(source.paymentTermsDays, -1);
  return {
    name: textOf(source.name),
    active: source.active !== false,
    balance: intOr(source.balance, 0),
    creditLimit: Math.max(0, intOr(source.creditLimit, 0)),
    tradeDiscountPercent: percent >= 0 && percent <= 100 ? percent : 0,
    paymentTermsDays: terms >= 0 && terms <= MAX_PAYMENT_TERMS_DAYS ? terms : null,
  };
}

export type PlanInput = {
  billNo: string;
  distributorId: string;
  distributor: PlanDistributor;
  settings: PlanSettings;
  lines: readonly BillInputLine[];
  order: { id: string; no: string } | null;
  note: string;
  /** Today in Colombo, YYYY-MM-DD: the issue date. */
  today: string;
  role: string;
  /** The caller asks to go ahead past the credit limit, with a reason. */
  override: { reason: string } | null;
};

export type PlanFailureCode =
  | 'inactive_distributor'
  | 'nothing_to_bill'
  | 'invalid_bill'
  | 'credit_limit_exceeded'
  | 'credit_override_forbidden';

export type PlanFailure = {
  ok: false;
  code: PlanFailureCode;
  message: string;
  details: Record<string, unknown>;
};

/** The bill as stored, without the fields the writer stamps (createdBy, createdAt, history). */
export type InvoiceFields = {
  type: typeof BILL_TYPE;
  billNo: string;
  distributorId: string;
  distributorName: string;
  orderId: string | null;
  orderNo: string;
  source: 'order' | 'manual';
  items: BillLine[];
  totals: BillTotals;
  vatRate: number;
  tradeDiscountPercent: number;
  paymentTermsDays: number;
  issueDate: string;
  dueDate: string;
  status: 'issued';
  paidAmount: number;
  note: string;
  noticeCount: number;
  creditOverride: {
    reason: string;
    balance: number;
    creditLimit: number;
    billTotal: number;
    overBy: number;
  } | null;
};

export type BillPlan = {
  ok: true;
  invoice: InvoiceFields;
  /** The distributor's balance once this bill is on it. */
  balanceAfter: number;
  credit: CreditCheck;
  overridden: boolean;
};

function failure(
  code: PlanFailureCode,
  message: string,
  details: Record<string, unknown> = {},
): PlanFailure {
  return { ok: false, code, message, details };
}

const CALC_MESSAGES: Record<BillCalcError, string> = {
  no_lines: 'There is nothing to bill.',
  too_many_lines: 'A bill can have at most 50 lines.',
  invalid_line: 'A line on this bill is not valid.',
  invalid_percent: 'The trade discount is not valid.',
  invalid_vat_rate: 'The VAT rate is not valid.',
  too_large: 'This bill is too large.',
};

/**
 * Prices the bill and decides whether it may be issued. Nothing is written.
 * Over the credit limit, the bill is refused unless the caller asked to go
 * ahead and their role allows it (see canOverrideCredit).
 */
export function planBill(input: PlanInput): BillPlan | PlanFailure {
  const { distributor, settings } = input;
  if (!distributor.active) {
    return failure('inactive_distributor', 'The distributor is missing or inactive.');
  }

  const calc = computeBill({
    lines: input.lines,
    tradeDiscountPercent: distributor.tradeDiscountPercent,
    vatRate: settings.vatRate,
  });
  if (!calc.ok) {
    return calc.error === 'no_lines'
      ? failure('nothing_to_bill', CALC_MESSAGES.no_lines)
      : failure('invalid_bill', CALC_MESSAGES[calc.error], { reason: calc.error });
  }

  const credit = checkCredit({
    balance: distributor.balance,
    creditLimit: distributor.creditLimit,
    billTotal: calc.totals.total,
  });
  let overridden = false;
  if (credit.exceeded) {
    const allowed = canOverrideCredit(input.role, settings.creditLimitMode);
    const facts = {
      balance: credit.balance,
      creditLimit: credit.creditLimit,
      billTotal: credit.billTotal,
      overBy: credit.overBy,
      mode: settings.creditLimitMode,
      canOverride: allowed,
    };
    if (input.override === null) {
      return failure(
        'credit_limit_exceeded',
        'This bill takes the distributor over its credit limit.',
        facts,
      );
    }
    if (!allowed) {
      return failure(
        'credit_override_forbidden',
        'You cannot go past this distributor’s credit limit.',
        facts,
      );
    }
    overridden = true;
  }

  const terms = distributor.paymentTermsDays ?? settings.defaultPaymentTermsDays;
  return {
    ok: true,
    overridden,
    credit,
    balanceAfter: distributor.balance + calc.totals.total,
    invoice: {
      type: BILL_TYPE,
      billNo: input.billNo,
      distributorId: input.distributorId,
      distributorName: distributor.name,
      orderId: input.order?.id ?? null,
      orderNo: input.order?.no ?? '',
      source: input.order ? 'order' : 'manual',
      items: calc.lines,
      totals: calc.totals,
      vatRate: settings.vatRate,
      tradeDiscountPercent: distributor.tradeDiscountPercent,
      paymentTermsDays: terms,
      issueDate: input.today,
      dueDate: dueDateFor(input.today, terms),
      status: 'issued',
      paidAmount: 0,
      note: input.note,
      noticeCount: 0,
      creditOverride:
        overridden && input.override
          ? {
              reason: input.override.reason,
              balance: credit.balance,
              creditLimit: credit.creditLimit,
              billTotal: credit.billTotal,
              overBy: credit.overBy,
            }
          : null,
    },
  };
}

// ------------------------------------------------------------------ cancel

export type CancelFailureCode = 'forbidden' | 'not_a_bill' | 'has_payments' | 'reason_required';

export type CancelDecision =
  | { ok: true; alreadyCancelled: boolean }
  | { ok: false; code: CancelFailureCode; message: string };

/**
 * Whether a bill may be cancelled: owners only, only a distributor bill, only
 * while nothing has been paid against it, and with a reason. Cancelling an
 * already cancelled bill is a harmless repeat.
 */
export function decideCancel(input: {
  role: string;
  type: string;
  status: string;
  paidAmount: number;
  reason: string;
}): CancelDecision {
  if (input.role !== 'owner') {
    return { ok: false, code: 'forbidden', message: 'Only the owner can cancel a bill.' };
  }
  if (input.type !== BILL_TYPE) {
    return { ok: false, code: 'not_a_bill', message: 'This is not a distributor bill.' };
  }
  if (input.status === 'cancelled') return { ok: true, alreadyCancelled: true };
  if (input.status !== 'issued' || input.paidAmount !== 0) {
    return {
      ok: false,
      code: 'has_payments',
      message: 'A bill with payments against it cannot be cancelled.',
    };
  }
  if (input.reason.trim() === '') {
    return { ok: false, code: 'reason_required', message: 'Give a reason for cancelling.' };
  }
  return { ok: true, alreadyCancelled: false };
}
