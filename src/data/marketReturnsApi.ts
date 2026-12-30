import { getDownloadURL, ref } from 'firebase/storage';
import { httpsCallable } from 'firebase/functions';
import { functions, storage } from '../firebase';
import { t } from '../lib/i18n';
import type { ClaimStatus, Outcome, ReturnStatus } from '../lib/marketReturns';
import { isRecord, readText } from '../lib/readers';

export type ReturnActionResult = {
  returnId: string;
  status: ReturnStatus;
  /** The return was already in this status; nothing changed. */
  alreadyDone: boolean;
  lines: number;
  credit: number;
  creditNoteNo: string;
};

export type ClaimActionResult = {
  claimId: string;
  claimNo: string;
  alreadyDone: boolean;
  totalValue: number;
  lineCount: number;
};

export type DecisionLineInput = { index: number; approvedQty: number; credit: number };

export type DecisionResult = {
  claimId: string;
  claimNo: string;
  status: ClaimStatus;
  alreadyDone: boolean;
  approvedValue: number;
  creditNoteNo: string;
};

export type InspectLineInput = {
  index: number;
  outcome: Outcome;
  creditAmount: number;
  photoPath: string;
};

const receiveCall = httpsCallable<
  { returnId: string; lines: { index: number; receivedQty: number }[] },
  ReturnActionResult
>(functions, 'receiveMarketReturn');
const inspectCall = httpsCallable<
  {
    returnId: string;
    lines: { index: number; outcome: Outcome; creditAmount: number; photoPath?: string }[];
  },
  ReturnActionResult
>(functions, 'inspectMarketReturn');
const claimCall = httpsCallable<{ returnIds: string[]; note: string }, ClaimActionResult>(
  functions,
  'submitClaim',
);

const decideCall = httpsCallable<
  { claimId: string; lines: DecisionLineInput[]; note: string },
  DecisionResult
>(functions, 'decideClaim');

/** The company's answer to a claim; the function posts the stock and the credit note. */
export async function decideClaim(
  claimId: string,
  lines: readonly DecisionLineInput[],
  note: string,
): Promise<DecisionResult> {
  return (await decideCall({ claimId, lines: [...lines], note })).data;
}

/** Confirms the goods arrived at the warehouse; `lines` lists only quantities that differ. */
export async function receiveMarketReturn(
  returnId: string,
  lines: readonly { index: number; receivedQty: number }[] = [],
): Promise<ReturnActionResult> {
  return (await receiveCall({ returnId, lines: [...lines] })).data;
}

/** Decides each line and the shop credit; stock and the credit note are posted by the function. */
export async function inspectMarketReturn(
  returnId: string,
  lines: readonly InspectLineInput[],
): Promise<ReturnActionResult> {
  const payload = lines.map((line) => ({
    index: line.index,
    outcome: line.outcome,
    creditAmount: line.creditAmount,
    ...(line.photoPath === '' ? {} : { photoPath: line.photoPath }),
  }));
  return (await inspectCall({ returnId, lines: payload })).data;
}

/** Builds a claim to the company from inspected returns with claim lines. */
export async function submitClaim(
  returnIds: readonly string[],
  note: string,
): Promise<ClaimActionResult> {
  return (await claimCall({ returnIds: [...returnIds], note })).data;
}

/** A download link for a photo stored with a return. */
export async function photoUrl(path: string): Promise<string> {
  return getDownloadURL(ref(storage, path));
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

/** A readable message for a failed market return or claim call. */
export function marketReturnErrorMessage(error: unknown): string {
  const { code, message, details } = errorParts(error);
  const info = isRecord(details) ? details : {};
  switch (readText(info, 'code')) {
    case 'wrong_status':
      return t('marketReturns.error.wrongStatus', { status: readText(info, 'status') });
    case 'not_received':
      return t('marketReturns.error.notReceived');
    case 'missing_line':
      return t('marketReturns.error.missingLine');
    case 'bad_credit':
      return t('marketReturns.error.badCredit');
    case 'photo_required':
      return t('marketReturns.error.photoRequired');
    case 'returns_stock_short':
      return t('marketReturns.error.stockShort');
    case 'invalid_received':
      return t('marketReturns.error.invalidReceived');
    case 'not_claimable':
      return t('marketReturns.error.notClaimable');
    case 'no_claim_lines':
      return t('marketReturns.error.noClaimLines');
    case 'bad_quantity':
      return t('marketReturns.error.badQuantity');
    case 'bad_claim_credit':
      return t('marketReturns.error.badClaimCredit');
    case 'note_required':
      return t('marketReturns.error.noteRequired');
    default:
      break;
  }
  switch (code) {
    case 'permission-denied':
      return t('marketReturns.error.permission');
    case 'unauthenticated':
      return t('marketReturns.error.signIn');
    case 'unavailable':
    case 'deadline-exceeded':
      return t('marketReturns.error.network');
    default:
      return message || t('marketReturns.error.generic');
  }
}
