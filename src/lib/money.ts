/**
 * Money helpers. All amounts are integer LKR cents (1 LKR = 100 cents).
 * Floats are never used to hold money; fractional inputs (quantities,
 * percentages) are scaled to integers and divided with round-half-up
 * (ties go away from zero, so a credit mirrors the matching charge).
 */

const CENTS_PER_LKR = 100;
const QTY_SCALE = 1000; // quantities carry up to 3 decimals
const PERCENT_SCALE = 100; // percentages carry up to 2 decimals
const PERCENT_DIVISOR = 100 * PERCENT_SCALE;

function assertSafe(value: number, what: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${what} must be a safe integer`);
  }
}

/** Integer division of n by d (d > 0), rounding half away from zero. */
function divRoundHalfUp(n: number, d: number): number {
  const abs = Math.abs(n);
  const numerator = 2 * abs + d;
  assertSafe(numerator, 'Amount');
  const denominator = 2 * d;
  const quotient = (numerator - (numerator % denominator)) / denominator;
  return n < 0 ? -quotient : quotient;
}

/** Scales a decimal number to an integer with `decimals` places, or throws. */
function scaleExact(value: number, scale: number, what: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${what} must be a finite number`);
  }
  const scaled = Math.round(value * scale);
  if (Math.abs(scaled / scale - value) > 1e-9) {
    throw new RangeError(`${what} has too many decimal places`);
  }
  assertSafe(scaled, what);
  return scaled;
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
  const negative = match[1] === '-';
  const whole = match[2] === '' ? '0' : (match[2] as string);
  const fraction = (match[3] ?? '').padEnd(3, '0');
  const cents = Number(whole) * CENTS_PER_LKR + Number(fraction.slice(0, 2));
  assertSafe(cents, 'Amount');
  const roundUp = Number(fraction.charAt(2)) >= 5 ? 1 : 0;
  const total = cents + roundUp;
  assertSafe(total, 'Amount');
  return negative ? -total : total;
}

/** Formats integer cents for display, e.g. 123456 -> "Rs. 1,234.56". */
export function formatLkr(cents: number): string {
  assertSafe(cents, 'Amount');
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / CENTS_PER_LKR);
  const fraction = String(abs % CENTS_PER_LKR).padStart(2, '0');
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${cents < 0 ? '-' : ''}Rs. ${grouped}.${fraction}`;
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
 * Unit price (cents) times quantity, rounded half up to whole cents.
 * Quantity may have up to 3 decimals (e.g. 2.5 kg).
 */
export function multiplyQty(unitCents: number, qty: number): number {
  assertSafe(unitCents, 'Unit price');
  const qtyScaled = scaleExact(qty, QTY_SCALE, 'Quantity');
  const product = unitCents * qtyScaled;
  assertSafe(product, 'Line total');
  return divRoundHalfUp(product, QTY_SCALE);
}

/**
 * `percent` percent of `cents`, rounded half up to whole cents.
 * Percent may have up to 2 decimals (e.g. 7.5 or 12.25).
 */
export function percentOf(cents: number, percent: number): number {
  assertSafe(cents, 'Amount');
  const percentScaled = scaleExact(percent, PERCENT_SCALE, 'Percent');
  const product = cents * percentScaled;
  assertSafe(product, 'Percent amount');
  return divRoundHalfUp(product, PERCENT_DIVISOR);
}
