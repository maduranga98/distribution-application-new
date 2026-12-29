import { HttpsError } from 'firebase-functions/v2/https';

/**
 * The parts of the company app an access profile can switch off for a manager
 * or store user. Mirrors src/lib/accessAreas.ts in the web app and areaOn() in
 * firestore.rules. The switched-off list travels in the `off` custom claim.
 */
export const AREAS = [
  'distributors',
  'reps',
  'products',
  'stock',
  'orders',
  'finance',
  'settings',
] as const;
export type Area = (typeof AREAS)[number];

export function readOff(value: unknown): Area[] {
  if (!Array.isArray(value)) return [];
  return AREAS.filter((area) => value.includes(area));
}

/** The area each callable changes. User administration is checked by target role instead. */
export const CALLABLE_AREAS: Readonly<Record<string, Area>> = {
  advanceOrder: 'orders',
  placeOrder: 'orders',
  sendGrn: 'orders',
  approveGrn: 'orders',
  rejectGrn: 'orders',
  cancelGrn: 'orders',
  createManualBill: 'orders',
  cancelBill: 'orders',
  resendBillNotice: 'orders',
  postLoading: 'reps',
  cancelLoading: 'reps',
  assignVehicle: 'reps',
  voidInvoiceBlock: 'reps',
  revokeRepDevice: 'reps',
  approveClosing: 'reps',
  rejectClosing: 'reps',
  adjustClosing: 'reps',
  resolveShortage: 'reps',
  setPaymentStatus: 'finance',
  recalcPartyBalance: 'finance',
  setCreditHold: 'finance',
  sendCreditReminders: 'finance',
  createChequeDeposit: 'finance',
  recordBankDeposit: 'finance',
  closeCashDay: 'finance',
  approveStockAdjust: 'stock',
  recalcBalances: 'stock',
  startStocktake: 'stock',
  finishStocktake: 'stock',
  cancelStocktake: 'stock',
  receiveMarketReturn: 'stock',
  inspectMarketReturn: 'stock',
  submitClaim: 'stock',
  resendSms: 'settings',
  sendTestSms: 'settings',
  rebuildStatsTotals: 'settings',
  setCompanyMode: 'settings',
  exportCompanyData: 'settings',
  resetDemoCompany: 'settings',
};

export function assertAreaOn(off: readonly string[], area: Area): void {
  if (off.includes(area)) {
    throw new HttpsError('permission-denied', 'Your access profile does not allow this.');
  }
}
