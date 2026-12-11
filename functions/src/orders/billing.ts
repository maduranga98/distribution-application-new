import { MAX_ORDER_TOTAL, type OrderItem } from './model';

/** Today's date in Colombo as YYYY-MM-DD; price lists take effect on Colombo dates. */
export function colomboToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export type PriceList = { active: boolean; effectiveFrom: string };

/** A price list counts only when it is active and already in effect on `today`. */
export function priceListApplies(list: PriceList | null, today: string): boolean {
  return list !== null && list.active && list.effectiveFrom <= today;
}

/**
 * The company price per base unit a distributor pays: the list's override when
 * the list applies and has one, otherwise the product's own company price.
 */
export function companyPriceFor(
  productPrice: number,
  list: PriceList | null,
  overridePrice: number | null,
  today: string,
): number {
  return priceListApplies(list, today) && overridePrice !== null ? overridePrice : productPrice;
}

export type BillLine = {
  productId: string;
  code: string;
  name: string;
  qty: number;
  unitPrice: number;
  vatApplicable: boolean;
  lineTotal: number;
};

export type BillTotals = {
  subtotal: number;
  vatableAmount: number;
  vatRate: number;
  vatAmount: number;
  total: number;
};

/** VAT on `amount` at a whole-percent `rate`, rounded half up to a cent. Integer maths only. */
export function vatOn(amount: number, rate: number): number {
  const basisPoints = rate * 100;
  return Math.floor((2 * amount * basisPoints + 10_000) / 20_000);
}

/**
 * The bill lines and totals for the quantities the store set. A line set at 0
 * is left out. VAT is charged on the VAT-applicable lines in one sum, so the
 * rounding happens once. Returns null if an amount would not stay exact.
 */
export function billFromItems(
  items: readonly OrderItem[],
  vatRate: number,
): { lines: BillLine[]; totals: BillTotals } | null {
  if (!Number.isInteger(vatRate) || vatRate < 0 || vatRate > 100) return null;
  const lines: BillLine[] = [];
  let subtotal = 0;
  let vatableAmount = 0;
  for (const item of items) {
    const qty = item.qtySet ?? 0;
    if (qty <= 0) continue;
    const lineTotal = qty * item.unitPrice;
    if (!Number.isSafeInteger(lineTotal)) return null;
    subtotal += lineTotal;
    if (item.vatApplicable) vatableAmount += lineTotal;
    if (subtotal > MAX_ORDER_TOTAL) return null;
    lines.push({
      productId: item.productId,
      code: item.code,
      name: item.name,
      qty,
      unitPrice: item.unitPrice,
      vatApplicable: item.vatApplicable,
      lineTotal,
    });
  }
  const vatAmount = vatOn(vatableAmount, vatRate);
  return {
    lines,
    totals: { subtotal, vatableAmount, vatRate, vatAmount, total: subtotal + vatAmount },
  };
}
