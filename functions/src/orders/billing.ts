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
