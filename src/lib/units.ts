/**
 * Base units and pack/loose conversion.
 *
 * Stock is always stored in base units (the smallest sellable unit). A product
 * has a pack size, the number of base units in one case, and the UI shows a
 * quantity as whole cases plus loose units: 1 case = 24 units, so 53 units is
 * "2 cases + 5 pcs". Everything here is integer arithmetic.
 */

import { t, type MessageKey } from './i18n';

export const BASE_UNITS = ['pcs', 'pack', 'bottle', 'can', 'box', 'kg', 'g', 'l', 'ml'] as const;
export type BaseUnit = (typeof BASE_UNITS)[number];

export const DEFAULT_BASE_UNIT: BaseUnit = 'pcs';

/** Largest number of base units in one case. */
export const MAX_PACK_SIZE = 10_000;
/** Largest quantity the app handles, in base units. */
export const MAX_QUANTITY = 1_000_000_000;

export function isBaseUnit(value: unknown): value is BaseUnit {
  return typeof value === 'string' && (BASE_UNITS as readonly string[]).includes(value);
}

/** Short label of a base unit, e.g. 'pcs' or 'L'. */
export function unitLabel(unit: BaseUnit): string {
  return t(`products.unit.${unit}` as MessageKey);
}

function assertPackSize(packSize: number): void {
  if (!Number.isSafeInteger(packSize) || packSize < 1) {
    throw new RangeError('Pack size must be a whole number of at least 1');
  }
}

function assertWhole(value: number, what: string): void {
  if (!Number.isSafeInteger(value)) throw new RangeError(`${what} must be a whole number`);
}

export type CasesAndLoose = { cases: number; loose: number };

/**
 * Splits a quantity in base units into whole cases and loose units.
 * A negative quantity (stock below zero) splits to two negative parts, so
 * -30 with a pack size of 24 is -1 case and -6 loose.
 */
export function toCasesAndLoose(quantity: number, packSize: number): CasesAndLoose {
  assertWhole(quantity, 'Quantity');
  assertPackSize(packSize);
  // `|| 0` turns a negative zero into 0.
  return {
    cases: Math.trunc(quantity / packSize) || 0,
    loose: quantity % packSize || 0,
  };
}

/** The quantity in base units for a number of cases plus loose units. */
export function fromCasesAndLoose(cases: number, loose: number, packSize: number): number {
  assertWhole(cases, 'Cases');
  assertWhole(loose, 'Loose units');
  assertPackSize(packSize);
  const total = cases * packSize + loose;
  if (!Number.isSafeInteger(total)) throw new RangeError('Quantity is too large');
  return total;
}

/**
 * A quantity for display: "2 cases + 5 pcs", "1 case", "5 pcs".
 * A product with a pack size of 1 has no cases, so it shows "5 pcs".
 */
export function formatQuantity(quantity: number, packSize: number, unit: BaseUnit): string {
  const label = unitLabel(unit);
  if (packSize <= 1) return `${quantity} ${label}`;
  const { cases, loose } = toCasesAndLoose(quantity, packSize);
  const caseText = t(Math.abs(cases) === 1 ? 'products.qty.case' : 'products.qty.cases', {
    count: cases,
  });
  if (cases === 0) return `${loose} ${label}`;
  if (loose === 0) return caseText;
  return `${caseText} + ${loose} ${label}`;
}

/** Like formatQuantity, with the base-unit total in brackets: "2 cases + 5 pcs (53 pcs)". */
export function formatQuantityWithTotal(
  quantity: number,
  packSize: number,
  unit: BaseUnit,
): string {
  const text = formatQuantity(quantity, packSize, unit);
  if (packSize <= 1) return text;
  return `${text} (${quantity} ${unitLabel(unit)})`;
}
