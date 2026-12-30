import { setGlobalOptions } from 'firebase-functions/v2';
import { onCall } from 'firebase-functions/v2/https';

// Cap concurrent containers per function to limit cost under unexpected load.
setGlobalOptions({ maxInstances: 10 });

export { createCompany, createUser, setUserActive } from './auth';
export { cancelBill, createManualBill, resendBillNotice } from './billing';
export { approveGrn, cancelGrn, rejectGrn, sendGrn } from './grn';
export {
  adjustClosing,
  approveClosing,
  onDayClosingCreated,
  onDayClosingResubmitted,
  rejectClosing,
  resolveShortage,
} from './closing';
export { cancelLoading, postLoading } from './loading';
export { postMaterialMovement, recordProduction } from './materials';
export {
  cancelPurchaseReceipt,
  closePurchaseOrder,
  receivePurchase,
  savePurchaseOrder,
} from './purchasing';
export {
  decideClaim,
  inspectMarketReturn,
  onMarketReturnCreated,
  receiveMarketReturn,
  submitClaim,
} from './marketReturns';
export { nightlyFirestoreExport } from './backup/export';
export { setCompanyMode } from './companyMode';
export {
  checkCompanyAvailability,
  createPlatformUser,
  exportCompanyData,
  nightlyCompanyStats,
  onCompanyDistributorWritten,
  onCompanyInvoiceCreated,
  onCompanyUserWritten,
  platformSupportRead,
  refreshCompanyStatsNow,
  resetOwnerPassword,
  setCompanyPlan,
  setCompanyStatus,
  setPlatformUserActive,
} from './platform';
export { advanceOrder, onOrderGrnApproved, placeOrder } from './orders';
export {
  onDispatch,
  onSmsQueued,
  resendSms,
  retryQueuedSms,
  sendTestSms,
  smsDeliveryReceipt,
} from './sms';
export { revokeRepDevice, reserveInvoiceBlock, voidInvoiceBlock } from './numbering';
export {
  assignVehicle,
  findRepCompanies,
  listUserSignIns,
  resetUserPassword,
  updateUser,
  deleteAccessProfile,
  saveAccessProfile,
  setUserAccess,
} from './team';
export {
  approveStockAdjust,
  cancelStocktake,
  finishStocktake,
  onInvoiceCreated,
  onStockMovementCreated,
  recalcBalances,
  startStocktake,
} from './stock';
export {
  dailySummaryEmail,
  onAttendanceCreatedStats,
  onCustomerBalanceStats,
  onDistributorBalanceStats,
  onInvoiceCancelledStats,
  onInvoiceCreatedStats,
  onMarketReturnCreatedStats,
  onPaymentCreatedStats,
  onPaymentStatusChangedStats,
  onSmsLogWrittenStats,
  onStockMovementCreatedStats,
  rebuildStatsTotals,
} from './stats';
export {
  checkCreditRisk,
  chequeReminders,
  createChequeDeposit,
  nightlyBalanceCheck,
  onBalanceAdjustmentCreated,
  onInvoiceCreatedBalance,
  onPaymentCreated,
  onPaymentStatusChanged,
  recalcPartyBalance,
  sendCreditReminders,
  setCreditHold,
  setPaymentStatus,
} from './finance';

export { resetDemoCompany } from './demo/resetDemo';

/** Health check callable: confirms the functions backend is deployed and reachable. */
export const health = onCall(() => ({
  ok: true,
  time: new Date().toISOString(),
}));
export {
  closeCashDay,
  onExpenseCreatedCashbook,
  onPaymentCreatedCashbook,
  onPaymentStatusChangedCashbook,
  recordBankDeposit,
} from './cashbook';
