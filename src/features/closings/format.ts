import { formatLkr } from '../../lib/money';
import { formatQuantity } from '../../lib/units';
import type { ClosingNames } from './useClosingNames';

/** A quantity in cases and loose units, using the product's own pack size. */
export function quantityText(names: ClosingNames, productId: string, qty: number): string {
  const product = names.products.get(productId);
  return formatQuantity(qty, product?.packSize ?? 1, product?.baseUnit ?? 'pcs');
}

/** A signed quantity: "+2 pcs", "-1 case". Zero has no sign. */
export function signedQuantity(names: ClosingNames, productId: string, qty: number): string {
  const text = quantityText(names, productId, Math.abs(qty));
  if (qty > 0) return `+${text}`;
  if (qty < 0) return `-${text}`;
  return text;
}

/** Signed money for a difference: "+Rs. 50.00", "-Rs. 100.00". */
export function signedLkr(cents: number): string {
  return cents > 0 ? `+${formatLkr(cents)}` : formatLkr(cents);
}

/** The tone of a difference: short is bad, over is a warning, zero is calm. */
export function differenceTone(amount: number | null): string {
  if (amount === null || amount === 0) return 'text-neutral-500';
  return amount < 0 ? 'font-medium text-red-700' : 'font-medium text-amber-700';
}
