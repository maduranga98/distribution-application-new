/**
 * Bill arithmetic, shared by the Cloud Functions and the dashboard.
 *
 * This file exists twice, identical: functions/src/billing/calc.ts and
 * src/lib/billing.ts (the functions package cannot import from the app). Both
 * carry the same tests. Change one, change the other.
 *
 * Money is integer LKR cents. Percentages are whole numbers. Every division
 * rounds half up to a cent; no float ever holds an amount.
 *
 *   lineTotal      = qty x unitPrice - lineDiscount
 *   subtotal       = sum of lineTotal
 *   tradeDiscount  = subtotal x tradeDiscountPercent / 100
 *   vatableAmount  = the VAT-applicable lines' share of the discounted subtotal
 *   vat            = vatableAmount x vatRate / 100
 *   total          = subtotal - tradeDiscount + vat
 */

/** Largest bill value, in LKR cents (Rs. 10,000,000,000.00). Keeps every product below exact. */
export const MAX_BILL_TOTAL = 1_000_000_000_000;
/** Largest unit price, in LKR cents per base unit (Rs. 10,000,000.00). */
export const MAX_BILL_UNIT_PRICE = 1_000_000_000;
/** Largest quantity on one line, in base units. */
export const MAX_BILL_QTY = 1_000_000;
/** Most lines on one bill. */
export const MAX_BILL_LINES = 50;
/** Longest payment term, in days. */
export const MAX_PAYMENT_TERMS_DAYS = 365;

export type BillInputLine = {
  productId: string;
  code: string;
  name: string;
  /** Base units. */
  qty: number;
  /** Cents per base unit. */
  unitPrice: number;
  /** Cents taken off this line before the trade discount. */
  lineDiscount: number;
  vatApplicable: boolean;
};

export type BillLine = BillInputLine & { lineTotal: number };

export type BillTotals = {
  subtotal: number;
  tradeDiscount: number;
  vatableAmount: number;
  vat: number;
  total: number;
};

export type BillCalcError =
  | 'no_lines'
  | 'too_many_lines'
  | 'invalid_line'
  | 'invalid_percent'
  | 'invalid_vat_rate'
  | 'too_large';

export type BillCalc =
  { ok: true; lines: BillLine[]; totals: BillTotals } | { ok: false; error: BillCalcError };

function isInt(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

/** n / d for n >= 0 and d > 0, rounded half up. */
function divRoundHalfUp(n: number, d: number): number {
  return Math.floor((2 * n + d) / (2 * d));
}

/** `percent` percent of `cents` (a whole percent, 0 to 100 or more for VAT), rounded half up. */
export function percentOfCents(cents: number, percent: number): number {
  return divRoundHalfUp(cents * percent, 100);
}

/** The share of `part` in `whole` applied to `amount`, rounded half up, in exact integer maths. */
function shareOf(amount: number, part: number, whole: number): number {
  if (whole === 0) return 0;
  const n = BigInt(amount) * BigInt(part);
  const d = BigInt(whole);
  return Number((2n * n + d) / (2n * d));
}

/**
 * Prices a bill. A line with a zero quantity is an error rather than being
 * dropped, so callers decide what an empty line means before they get here.
 */
export function computeBill(input: {
  lines: readonly BillInputLine[];
  tradeDiscountPercent: number;
  vatRate: number;
}): BillCalc {
  const { lines, tradeDiscountPercent, vatRate } = input;
  if (!isInt(tradeDiscountPercent, 0, 100)) return { ok: false, error: 'invalid_percent' };
  if (!isInt(vatRate, 0, 100)) return { ok: false, error: 'invalid_vat_rate' };
  if (lines.length === 0) return { ok: false, error: 'no_lines' };
  if (lines.length > MAX_BILL_LINES) return { ok: false, error: 'too_many_lines' };

  const priced: BillLine[] = [];
  const seen = new Set<string>();
  let subtotal = 0;
  let vatableGross = 0;
  for (const line of lines) {
    if (
      line.productId === '' ||
      seen.has(line.productId) ||
      !isInt(line.qty, 1, MAX_BILL_QTY) ||
      !isInt(line.unitPrice, 0, MAX_BILL_UNIT_PRICE) ||
      !isInt(line.lineDiscount, 0, MAX_BILL_TOTAL)
    ) {
      return { ok: false, error: 'invalid_line' };
    }
    seen.add(line.productId);
    const gross = line.qty * line.unitPrice;
    if (!Number.isSafeInteger(gross) || line.lineDiscount > gross) {
      return { ok: false, error: 'invalid_line' };
    }
    const lineTotal = gross - line.lineDiscount;
    subtotal += lineTotal;
    if (line.vatApplicable) vatableGross += lineTotal;
    if (subtotal > MAX_BILL_TOTAL) return { ok: false, error: 'too_large' };
    priced.push({ ...line, lineTotal });
  }

  const tradeDiscount = percentOfCents(subtotal, tradeDiscountPercent);
  // The trade discount comes off the VAT-applicable lines in proportion to their value.
  const vatableAmount = vatableGross - shareOf(tradeDiscount, vatableGross, subtotal);
  const vat = percentOfCents(vatableAmount, vatRate);
  const total = subtotal - tradeDiscount + vat;
  return {
    ok: true,
    lines: priced,
    totals: { subtotal, tradeDiscount, vatableAmount, vat, total },
  };
}

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whether `value` is a real calendar date written YYYY-MM-DD. */
export function isIsoDate(value: string): boolean {
  const match = YMD.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** The date `termsDays` after `issueDate` (both YYYY-MM-DD), carried across month and year ends. */
export function dueDateFor(issueDate: string, termsDays: number): string {
  if (!isIsoDate(issueDate)) throw new RangeError(`Invalid issue date: ${issueDate}`);
  if (!isInt(termsDays, 0, MAX_PAYMENT_TERMS_DAYS)) {
    throw new RangeError(`Invalid payment terms: ${termsDays}`);
  }
  const start = Date.parse(`${issueDate}T00:00:00.000Z`);
  return new Date(start + termsDays * 86_400_000).toISOString().slice(0, 10);
}

export type CreditMode = 'warn' | 'block';

export type CreditCheck = {
  /** 0 means the distributor has no limit. */
  creditLimit: number;
  balance: number;
  billTotal: number;
  /** Balance plus this bill. */
  projected: number;
  exceeded: boolean;
  /** How far past the limit the projected balance goes (0 when it does not). */
  overBy: number;
};

/** Compares the outstanding balance plus this bill with the credit limit. */
export function checkCredit(input: {
  balance: number;
  creditLimit: number;
  billTotal: number;
}): CreditCheck {
  const { balance, creditLimit, billTotal } = input;
  const projected = balance + billTotal;
  const exceeded = creditLimit > 0 && projected > creditLimit;
  return {
    creditLimit,
    balance,
    billTotal,
    projected,
    exceeded,
    overBy: exceeded ? projected - creditLimit : 0,
  };
}

/**
 * Who may go ahead past the limit. The owner always may. A manager may only
 * when the company's mode is 'warn'; in 'block' mode it is the owner's call.
 */
export function canOverrideCredit(role: string, mode: CreditMode): boolean {
  return role === 'owner' || (role === 'manager' && mode === 'warn');
}
