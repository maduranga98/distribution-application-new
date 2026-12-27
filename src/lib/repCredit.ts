/** The credit rules as the rep app applies them (mirrors functions/src/finance/creditCheck.ts). */
export type CreditMode = 'warn' | 'block';

/** Only a sale paid in full in cash at the door is not on credit. */
export function isCreditSale(paidInCash: boolean): boolean {
  return !paidInCash;
}
