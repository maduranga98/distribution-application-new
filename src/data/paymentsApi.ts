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
  { paymentId: string; status: 'banked' | 'bounced' | 'cancelled'; reason?: string },
  SetStatusResult
>(functions, 'setPaymentStatus');
const recalcCall = httpsCallable<{ partyType: PartyType; partyId: string }, RecalcPartyResult>(
  functions,
  'recalcPartyBalance',
);

/** Marks a payment banked, bounced or cancelled; a bounce or cancel needs a reason. */
export async function setPaymentStatus(
  paymentId: string,
  status: 'banked' | 'bounced' | 'cancelled',
  reason: string,
): Promise<SetStatusResult> {
  const payload = reason === '' ? { paymentId, status } : { paymentId, status, reason };
  return (await statusCall(payload)).data;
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
    code: typeof source.code === 'string' ? source.code.replace(/^(functions|firestore)\//, '') : '',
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
