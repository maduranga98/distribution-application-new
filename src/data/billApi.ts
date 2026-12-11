import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import type { BillTotals } from '../lib/billing';
import { parseCreditWarning, type CreditWarning } from '../lib/bills';
import { t } from '../lib/i18n';
import { isRecord, readText } from '../lib/readers';

export type ManualBillPayload = {
  distributorId: string;
  /** One id per submit, so a retry never makes a second bill. */
  clientRef: string;
  note: string;
  lines: { productId: string; qty: number; unitPrice: number; lineDiscount: number }[];
  creditOverride?: { reason: string };
};

export type ManualBillResult = {
  billId: string;
  billNo: string;
  total: number;
  totals: BillTotals;
  overridden: boolean;
  alreadyDone: boolean;
};

export type CancelBillResult = { billId: string; billNo: string; alreadyDone: boolean };

export type ResendNoticeResult = { billId: string; channels: ('email' | 'sms')[] };

const manualCall = httpsCallable<ManualBillPayload, ManualBillResult>(
  functions,
  'createManualBill',
);
const cancelCall = httpsCallable<{ billId: string; reason: string }, CancelBillResult>(
  functions,
  'cancelBill',
);
const resendCall = httpsCallable<{ billId: string }, ResendNoticeResult>(
  functions,
  'resendBillNotice',
);

/** A bill for goods sold to a distributor without an order. Owner and manager only. */
export async function createManualBill(payload: ManualBillPayload): Promise<ManualBillResult> {
  return (await manualCall(payload)).data;
}

/** The owner cancels an unpaid bill; nothing is deleted. */
export async function cancelBill(billId: string, reason: string): Promise<CancelBillResult> {
  return (await cancelCall({ billId, reason })).data;
}

/** Emails and texts the distributor the bill again. */
export async function resendBillNotice(billId: string): Promise<ResendNoticeResult> {
  return (await resendCall({ billId })).data;
}

function errorParts(error: unknown): { code: string; message: string; details: unknown } {
  if (typeof error !== 'object' || error === null) return { code: '', message: '', details: null };
  const source = error as { code?: unknown; message?: unknown; details?: unknown };
  return {
    code: typeof source.code === 'string' ? source.code.replace(/^functions\//, '') : '',
    message: typeof source.message === 'string' ? source.message : '',
    details: source.details ?? null,
  };
}

/** The credit warning inside a failed bill call, or null when it failed for another reason. */
export function creditWarningOf(error: unknown): CreditWarning | null {
  return parseCreditWarning(errorParts(error).details);
}

/** A readable message for a failed bill call. */
export function billErrorMessage(error: unknown): string {
  const { code, message, details } = errorParts(error);
  const info = isRecord(details) ? details : {};
  switch (readText(info, 'code')) {
    case 'credit_limit_exceeded':
      return t('bills.error.creditExceeded');
    case 'credit_override_forbidden':
      return t('bills.error.overrideForbidden');
    case 'direct_mode':
      return t('bills.error.directMode');
    case 'inactive_distributor':
      return t('bills.error.inactiveDistributor');
    case 'unavailable_product':
      return t('bills.error.unavailableProduct');
    case 'nothing_to_bill':
      return t('bills.error.nothingToBill');
    case 'invalid_bill':
      return t('bills.error.invalidBill');
    case 'has_payments':
      return t('bills.error.hasPayments');
    case 'reason_required':
      return t('bills.error.reasonRequired');
    case 'not_a_bill':
      return t('bills.error.notFound');
    case 'cancelled':
      return t('bills.error.cancelled');
    case 'no_channel':
      return t('bills.error.noChannel');
    case 'forbidden':
      return t('bills.error.forbidden');
    default:
      break;
  }
  switch (code) {
    case 'permission-denied':
      return t('bills.error.forbidden');
    case 'not-found':
      return t('bills.error.notFound');
    case 'unauthenticated':
      return t('bills.error.signIn');
    case 'unavailable':
    case 'deadline-exceeded':
      return t('bills.error.network');
    default:
      return message || t('error.generic');
  }
}
