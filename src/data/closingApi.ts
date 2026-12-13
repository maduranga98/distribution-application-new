import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import type { ClosingStatus, Resolution, ShortageStatus, StockLine } from '../lib/closings';
import { t } from '../lib/i18n';
import { isRecord, readText } from '../lib/readers';

export type ClosingActionResult = {
  closingId: string;
  status: ClosingStatus;
  /** The closing was already in this status; nothing changed. */
  alreadyDone: boolean;
  shortages: number;
  surplusLines: number;
};

export type ShortageActionResult = {
  shortageId: string;
  status: ShortageStatus;
  alreadyDone: boolean;
  movementId: string;
  cashbookId: string;
};

export type AdjustInput = {
  closingId: string;
  stock: readonly StockLine[];
  cash: number;
  cheques: number;
  chequeCount: number;
  note: string;
};

const approveCall = httpsCallable<{ closingId: string; note: string }, ClosingActionResult>(
  functions,
  'approveClosing',
);
const rejectCall = httpsCallable<{ closingId: string; note: string }, ClosingActionResult>(
  functions,
  'rejectClosing',
);
const adjustCall = httpsCallable<
  Omit<AdjustInput, 'stock'> & { stock: StockLine[] },
  ClosingActionResult
>(functions, 'adjustClosing');
const resolveCall = httpsCallable<
  { shortageId: string; resolution: Resolution; note: string },
  ShortageActionResult
>(functions, 'resolveShortage');

/** Unloads the counted stock, opens shortages and records the handover. */
export async function approveClosing(closingId: string, note = ''): Promise<ClosingActionResult> {
  return (await approveCall({ closingId, note })).data;
}

/** Sends the closing back to the rep with a note. */
export async function rejectClosing(closingId: string, note: string): Promise<ClosingActionResult> {
  return (await rejectCall({ closingId, note })).data;
}

/** The distributor corrects the counts; both values are kept in the closing's history. */
export async function adjustClosing(input: AdjustInput): Promise<ClosingActionResult> {
  return (await adjustCall({ ...input, stock: [...input.stock] })).data;
}

/** Recovers, writes off or waives an open shortage. */
export async function resolveShortage(
  shortageId: string,
  resolution: Resolution,
  note: string,
): Promise<ShortageActionResult> {
  return (await resolveCall({ shortageId, resolution, note })).data;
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

/** A readable message for a failed closing or shortage call. */
export function closingErrorMessage(error: unknown): string {
  const { code, message, details } = errorParts(error);
  const info = isRecord(details) ? details : {};
  switch (readText(info, 'code')) {
    case 'expected_pending':
      return t('closings.error.expectedPending');
    case 'wrong_status':
      return t('closings.error.wrongStatus', { status: readText(info, 'status') });
    case 'vehicle_stock_changed':
      return t('closings.error.vehicleChanged');
    case 'unknown_product':
      return t('closings.error.unknownProduct');
    case 'invalid_declared':
      return t('closings.error.invalidCounts');
    case 'approval_required':
      return t('shortages.error.approvalRequired');
    case 'note_required':
      return t('shortages.error.noteRequired');
    default:
      break;
  }
  switch (code) {
    case 'permission-denied':
      return t('closings.error.permission');
    case 'unauthenticated':
      return t('closings.error.signIn');
    case 'unavailable':
    case 'deadline-exceeded':
      return t('closings.error.network');
    default:
      return message || t('closings.error.generic');
  }
}
