/**
 * Product prices: the four price fields, their consistency rules and the
 * percentage price change used by bulk actions.
 *
 * Prices are integer LKR cents per base unit. Percentages are basis points
 * (1 percent = 100), never floats. A percentage change rounds the *new* price
 * half up to a whole cent: 10.05 less 10 percent is 9.045, which becomes 9.05.
 */

import type { MessageKey } from './i18n';
import { percentOf } from './money';

export const PRICE_FIELDS = ['cost', 'companyPrice', 'distributorPrice', 'mrp'] as const;
export type PriceField = (typeof PRICE_FIELDS)[number];

export type Prices = Record<PriceField, number>;
/** A set of prices where some may be absent (an override that covers one price only). */
export type PartialPrices = Partial<Record<PriceField, number>>;

/** Largest price accepted per base unit: Rs. 10,000,000.00 in cents. */
export const MAX_PRICE_CENTS = 1_000_000_000;

/** A percentage change is limited to -99 percent .. +1000 percent. */
export const MIN_PERCENT_BP = -9_900;
export const MAX_PERCENT_BP = 100_000;

const BASIS_POINTS_PER_UNIT = 10_000;

export type PriceIssue = { field: PriceField; key: MessageKey };

/** Problems with a set of prices: negative or too large amounts, and an MRP below a selling price. */
export function priceIssues(prices: Prices): PriceIssue[] {
  const issues: PriceIssue[] = [];
  for (const field of PRICE_FIELDS) {
    const value = prices[field];
    if (value < 0) issues.push({ field, key: 'products.error.negativePrice' });
    else if (value > MAX_PRICE_CENTS) issues.push({ field, key: 'products.error.priceTooLarge' });
  }
  if (prices.mrp < prices.companyPrice || prices.mrp < prices.distributorPrice) {
    issues.push({ field: 'mrp', key: 'products.error.mrpBelowPrice' });
  }
  return issues;
}

/**
 * Reads a percentage such as "12.5", "-10" or "+5" as basis points (1250,
 * -1000, 500). At most two decimals; anything else is null. No floats.
 */
export function parsePercentToBasisPoints(text: string): number | null {
  const match = /^([+-])?(\d{1,4})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const basisPoints = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
  return match[1] === '-' ? -basisPoints || 0 : basisPoints;
}

/** Basis points as a percentage string: 1250 -> "12.5", -1000 -> "-10". */
export function formatBasisPoints(basisPoints: number): string {
  const sign = basisPoints < 0 ? '-' : '';
  const abs = Math.abs(basisPoints);
  const whole = Math.floor(abs / 100);
  const fraction = String(abs % 100)
    .padStart(2, '0')
    .replace(/0+$/, '');
  return `${sign}${whole}${fraction ? `.${fraction}` : ''}`;
}

/** Whether `basisPoints` is a change the bulk action accepts. */
export function isValidPercentChange(basisPoints: number): boolean {
  return (
    Number.isInteger(basisPoints) && basisPoints >= MIN_PERCENT_BP && basisPoints <= MAX_PERCENT_BP
  );
}

/** A price changed by `basisPoints`, rounded half up to whole cents. */
export function applyPercentChange(cents: number, basisPoints: number): number {
  if (!isValidPercentChange(basisPoints)) throw new RangeError('Percentage change is out of range');
  return percentOf(cents, BASIS_POINTS_PER_UNIT + basisPoints);
}

export type PriceChangeRow = {
  id: string;
  code: string;
  name: string;
  old: Prices;
  next: Prices;
  /** The price fields whose value differs. */
  changed: PriceField[];
  /** Problems with the new prices; a row with issues is not applied. */
  issues: PriceIssue[];
};

export type PriceChangeSource = { id: string; code: string; name: string } & Prices;

/**
 * The old and new prices of each product when `fields` change by `basisPoints`.
 * A row whose new prices break a rule (MRP below a selling price, an amount
 * that is too large) carries the issues and is skipped when applying.
 */
export function previewPriceChange(
  products: readonly PriceChangeSource[],
  fields: readonly PriceField[],
  basisPoints: number,
): PriceChangeRow[] {
  return products.map((product) => {
    const old: Prices = {
      cost: product.cost,
      companyPrice: product.companyPrice,
      distributorPrice: product.distributorPrice,
      mrp: product.mrp,
    };
    const next: Prices = { ...old };
    for (const field of fields) next[field] = applyPercentChange(old[field], basisPoints);
    const changed = PRICE_FIELDS.filter((field) => old[field] !== next[field]);
    return {
      id: product.id,
      code: product.code,
      name: product.name,
      old,
      next,
      changed,
      issues: changed.length > 0 ? priceIssues(next) : [],
    };
  });
}

/** Rows a bulk price change will write: changed, and with no problems. */
export function applicableRows(rows: readonly PriceChangeRow[]): PriceChangeRow[] {
  return rows.filter((row) => row.changed.length > 0 && row.issues.length === 0);
}
