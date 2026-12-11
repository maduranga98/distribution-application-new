import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import type { GrnStatus, ReceiptLinePayload } from '../lib/grn';
import { formatQuantity } from '../lib/units';
import { t } from '../lib/i18n';
import { isRecord, readInt, readText } from '../lib/readers';

export type GrnActionResult = {
  grnId: string;
  grnNo: string;
  status: GrnStatus;
  /** The GRN was already in this status; nothing changed. */
  alreadyDone: boolean;
};

const sendCall = httpsCallable<{ grnId: string }, GrnActionResult>(functions, 'sendGrn');
const approveCall = httpsCallable<{ grnId: string; lines: ReceiptLinePayload[] }, GrnActionResult>(
  functions,
  'approveGrn',
);
const rejectCall = httpsCallable<{ grnId: string; reason: string }, GrnActionResult>(
  functions,
  'rejectGrn',
);
const cancelCall = httpsCallable<{ grnId: string; reason: string }, GrnActionResult>(
  functions,
  'cancelGrn',
);

/** Validates the stock, numbers the GRN, moves it to 'sent' and posts the grn_out movements. */
export async function sendGrn(grnId: string): Promise<GrnActionResult> {
  return (await sendCall({ grnId })).data;
}

/** The distributor confirms what arrived; shortages go back to the store or are written off. */
export async function approveGrn(
  grnId: string,
  lines: readonly ReceiptLinePayload[],
): Promise<GrnActionResult> {
  return (await approveCall({ grnId, lines: [...lines] })).data;
}

/** The distributor refuses the delivery; the goods return to the store. */
export async function rejectGrn(grnId: string, reason: string): Promise<GrnActionResult> {
  return (await rejectCall({ grnId, reason })).data;
}

/** The company withdraws a draft or a sent GRN; the transit movements are reversed. */
export async function cancelGrn(grnId: string, reason: string): Promise<GrnActionResult> {
  return (await cancelCall({ grnId, reason })).data;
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

/** A readable message for a failed GRN call. */
export function grnErrorMessage(error: unknown): string {
  const { code, message, details } = errorParts(error);
  const info = isRecord(details) ? details : {};
  const reason = readText(info, 'code');

  if (reason === 'insufficient_stock') {
    const shortages: unknown[] = Array.isArray(info.shortages) ? (info.shortages as unknown[]) : [];
    const lines = shortages.flatMap((entry) => {
      if (!isRecord(entry)) return [];
      return [
        t('grn.error.shortageLine', {
          name: readText(entry, 'name'),
          available: formatQuantity(readInt(entry, 'available'), 1, 'pcs'),
          requested: formatQuantity(readInt(entry, 'requested'), 1, 'pcs'),
        }),
      ];
    });
    return [t('grn.error.insufficientStock'), ...lines].join(' ');
  }
  if (reason === 'invalid_receipt') return t('grn.error.invalidReceipt');
  if (reason === 'wrong_status')
    return t('grn.error.wrongStatus', { status: readText(info, 'status') });
  if (reason === 'transit_mismatch') return t('grn.error.transitMismatch');

  switch (code) {
    case 'permission-denied':
      return t('grn.error.permission');
    case 'unauthenticated':
      return t('grn.error.signIn');
    case 'unavailable':
    case 'deadline-exceeded':
      return t('grn.error.network');
    default:
      return message || t('error.generic');
  }
}
