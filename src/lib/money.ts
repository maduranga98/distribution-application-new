/**
 * Money helpers. All amounts are integer LKR cents (1 LKR = 100 cents).
 * Floats never hold money, and percentages are integers (percent or basis
 * points). Divisions round half up; ties go away from zero so a credit
 * mirrors the matching charge.
 */

const CENTS_PER_LKR = 100;
const BASIS_POINTS_PER_PERCENT = 100;
const BASIS_POINTS_DIVISOR = 10_000;

function assertSafe(value: number, what: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${what} must be a safe integer`);
  }
}

/** Integer division of n by d (d > 0), rounding half away from zero. */
function divRoundHalfUp(n: number, d: number): number {
  const numerator = 2 * Math.abs(n) + d;
  assertSafe(numerator, 'Amount');
  const denominator = 2 * d;
  const quotient = (numerator - (numerator % denominator)) / denominator;
  return n < 0 ? -quotient : quotient;
}

/**
 * Parses a user-entered amount such as "1,234.5" into integer cents.
 * Digits beyond the second decimal are rounded half up ("10.005" -> 1001).
 * Throws RangeError on anything that is not a plain decimal number.
 */
export function toCents(input: string): number {
  const cleaned = input.trim().replace(/,/g, '');
  const match = /^([+-])?(\d*)(?:\.(\d*))?$/.exec(cleaned);
  if (!match || (match[2] === '' && (match[3] ?? '') === '')) {
    throw new RangeError(`Invalid amount: "${input}"`);
  }
  const whole = match[2] === '' ? '0' : (match[2] as string);
  const fraction = (match[3] ?? '').padEnd(3, '0');
  const cents = Number(whole) * CENTS_PER_LKR + Number(fraction.slice(0, 2));
  assertSafe(cents, 'Amount');
  const total = cents + (Number(fraction.charAt(2)) >= 5 ? 1 : 0);
  assertSafe(total, 'Amount');
  return match[1] === '-' ? -total : total;
}

/** Formats integer cents for display, e.g. 123456 -> "Rs. 1,234.56". */
export function formatLkr(cents: number): string {
  return `${cents < 0 ? '-' : ''}Rs. ${centsToDecimal(Math.abs(cents), true)}`;
}

/**
 * Integer cents as a plain decimal string, e.g. 123456 -> "1234.56".
 * Pass `grouped` to add thousands separators. Used by inputs and exports.
 */
export function centsToDecimal(cents: number, grouped = false): string {
  assertSafe(cents, 'Amount');
  const abs = Math.abs(cents);
  const whole = String(Math.floor(abs / CENTS_PER_LKR));
  const fraction = String(abs % CENTS_PER_LKR).padStart(2, '0');
  const digits = grouped ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : whole;
  return `${cents < 0 ? '-' : ''}${digits}.${fraction}`;
}

/** Sums integer cent amounts. */
export function add(...amounts: number[]): number {
  let total = 0;
  for (const amount of amounts) {
    assertSafe(amount, 'Amount');
    total += amount;
    assertSafe(total, 'Total');
  }
  return total;
}

/**
 * `basisPoints` of `cents`, rounded half up to whole cents.
 * 100 basis points = 1 percent, so 1800 = 18%.
 */
export function percentOf(cents: number, basisPoints: number): number {
  assertSafe(cents, 'Amount');
  assertSafe(basisPoints, 'Basis points');
  const product = cents * basisPoints;
  assertSafe(product, 'Percent amount');
  return divRoundHalfUp(product, BASIS_POINTS_DIVISOR);
}

/**
 * VAT on a subtotal. `rate` is a whole percent (company setting vatRate,
 * default 18), never a float. Rounded half up to whole cents.
 */
export function vat(subtotal: number, rate: number): number {
  assertSafe(rate, 'VAT rate');
  return percentOf(subtotal, rate * BASIS_POINTS_PER_PERCENT);
}
