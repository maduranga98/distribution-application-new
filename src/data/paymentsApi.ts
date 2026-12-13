import { httpsCallable } from 'firebase/functions';
import { collection, doc, getDocFromServer, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, functions } from '../firebase';
import { t } from '../lib/i18n';
import type { AdjustmentWrite } from '../lib/adjustments';
import type { PartyType } from '../lib/financeSources';
import type { DistributorPaymentWrite } from '../lib/payments';
import { isRecord, readText } from '../lib/readers';
import type { AuditActor } from './audit';

export type SetStatusResult = { paymentId: string; status: string; alreadyDone: boolean };

export type DepositRequest = {
  paymentIds: string[];
  bankName: string;
  accountLast4?: string;
  date: string;
  requestId: string;
};

export type DepositResult = {
  depositId: string;
  depositNo: string;
  chequeCount: number;
  totalAmount: number;
  alreadyDone: boolean;
};

/** Why one cheque was refused for a slip, as listed by the function. */
export type DepositOffender = { paymentId: string; reason: string };

export type RecalcPartyResult = {
  partyType: PartyType;
  partyId: string;
  before: number;
  after: number;
  corrected: boolean;
  caughtUp: number;
  unprocessed: number;
  mismatches: number;
};

const statusCall = httpsCallable<
  {
    paymentId: string;
    status: 'banked' | 'bounced' | 'cancelled';
    reason?: string;
    bounceCharge?: number;
    bouncedAt?: string;
  },
  SetStatusResult
>(functions, 'setPaymentStatus');
const depositCall = httpsCallable<DepositRequest, DepositResult>(functions, 'createChequeDeposit');
const recalcCall = httpsCallable<{ partyType: PartyType; partyId: string }, RecalcPartyResult>(
  functions,
  'recalcPartyBalance',
);

/** Marks a payment banked, bounced or cancelled; a bounce or cancel needs a reason. */
export async function setPaymentStatus(
  paymentId: string,
  status: 'banked' | 'bounced' | 'cancelled',
  reason: string,
  bounce?: { charge: number; date: string },
): Promise<SetStatusResult> {
  const payload = {
    paymentId,
    status,
    ...(reason === '' ? {} : { reason }),
    ...(bounce && bounce.charge > 0 ? { bounceCharge: bounce.charge } : {}),
    ...(bounce && bounce.date !== '' ? { bouncedAt: bounce.date } : {}),
  };
  return (await statusCall(payload)).data;
}

/**
 * Banks the cheques on one deposit slip. The same requestId never makes a second
 * slip, so a retry after a lost answer returns the first.
 */
export async function createChequeDeposit(request: DepositRequest): Promise<DepositResult> {
  const payload: DepositRequest =
    request.accountLast4 === undefined || request.accountLast4 === ''
      ? {
          paymentIds: request.paymentIds,
          bankName: request.bankName,
          date: request.date,
          requestId: request.requestId,
        }
      : request;
  return (await depositCall(payload)).data;
}

/** The cheques the function refused, from a failed createChequeDeposit call. */
export function depositOffenders(error: unknown): DepositOffender[] {
  if (typeof error !== 'object' || error === null) return [];
  const details = (error as { details?: unknown }).details;
  if (!isRecord(details) || !Array.isArray(details.offenders)) return [];
  const rows: DepositOffender[] = [];
  for (const item of details.offenders as unknown[]) {
    if (isRecord(item))
      rows.push({ paymentId: readText(item, 'paymentId'), reason: readText(item, 'reason') });
  }
  return rows;
}

/** The owner rebuilds one party's balance from its documents. */
export async function recalcPartyBalance(
  partyType: PartyType,
  partyId: string,
): Promise<RecalcPartyResult> {
  return (await recalcCall({ partyType, partyId })).data;
}

/**
 * Records a distributor's payment: the only payment write the dashboard makes.
 * The id is chosen by the caller (once per form), so a retry after a lost
 * answer finds the document that is already there instead of making a second.
 * The receipt number, the allocations and the balance are done by the
 * payment function. The fields match validPayment in firestore.rules.
 */
export async function recordDistributorPayment(params: {
  companyId: string;
  actor: AuditActor;
  id: string;
  write: DistributorPaymentWrite;
}): Promise<string> {
  const { companyId, actor, id, write } = params;
  const ref = doc(collection(db, 'companies', companyId, 'payments'), id);
  try {
    await setDoc(ref, {
      ...write,
      receivedBy: actor.uid,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    // A retry of a save that went through is refused (payments are never updated): that is success.
    const existing = await getDocFromServer(ref).catch(() => null);
    if (!existing?.exists()) throw error;
  }
  return id;
}

/** The owner adds a manual balance adjustment. The balance and the audit entry come from the function. */
export async function addBalanceAdjustment(params: {
  companyId: string;
  actor: AuditActor;
  id: string;
  write: AdjustmentWrite;
}): Promise<string> {
  const { companyId, actor, id, write } = params;
  const ref = doc(collection(db, 'companies', companyId, 'balanceAdjustments'), id);
  try {
    await setDoc(ref, { ...write, createdBy: actor.uid, createdAt: serverTimestamp() });
  } catch (error) {
    const existing = await getDocFromServer(ref).catch(() => null);
    if (!existing?.exists()) throw error;
  }
  return id;
}

function errorParts(error: unknown): { code: string; message: string; detail: string } {
  if (typeof error !== 'object' || error === null) return { code: '', message: '', detail: '' };
  const source = error as { code?: unknown; message?: unknown; details?: unknown };
  return {
    code:
      typeof source.code === 'string' ? source.code.replace(/^(functions|firestore)\//, '') : '',
    message: typeof source.message === 'string' ? source.message : '',
    detail: isRecord(source.details) ? readText(source.details, 'code') : '',
  };
}

/** A readable message for a failed finance call or write. */
export function financeErrorMessage(error: unknown): string {
  const { code, message, detail } = errorParts(error);
  switch (detail) {
    case 'forbidden':
      return t('finance.error.forbidden');
    case 'reason_required':
      return t('finance.error.reasonRequired');
    case 'not_found':
      return t('finance.error.notFound');
    case 'invalid_transition':
      return t('finance.error.transition');
    case 'invalid_request':
      return t('finance.error.invalid');
    case 'deposit_rejected':
      return t('deposit.error.rejected');
    case 'bounce_only':
      return t('finance.error.invalid');
    case 'invalid_date':
      return t('finance.error.invalid');
    default:
      break;
  }
  switch (code) {
    case 'permission-denied':
      return t('finance.error.forbidden');
    case 'not-found':
      return t('finance.error.notFound');
    case 'unauthenticated':
      return t('finance.error.signIn');
    case 'unavailable':
    case 'deadline-exceeded':
      return t('finance.error.network');
    default:
      return message || t('error.generic');
  }
}
