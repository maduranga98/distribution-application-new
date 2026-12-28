import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import type { LoadingStatus } from '../lib/loading';
import { isRecord, readInt, readText } from '../lib/readers';
import { formatQuantity, type BaseUnit } from '../lib/units';
import { t } from '../lib/i18n';

/** A line the warehouse could not serve, from postLoading. */
export type ShortLine = {
  productId: string;
  name: string;
  available: number;
  requested: number;
  short: number;
};

export type LoadingActionResult = {
  loadingId: string;
  loadingNo: string;
  status: LoadingStatus;
  /** The loading was already in this status; nothing changed. */
  alreadyDone: boolean;
  /** Set only when nothing was posted because the warehouse is short. */
  short: ShortLine[];
};

const postCall = httpsCallable<{ loadingId: string }, LoadingActionResult>(
  functions,
  'postLoading',
);
const cancelCall = httpsCallable<{ loadingId: string; reason: string }, LoadingActionResult>(
  functions,
  'cancelLoading',
);

/**
 * Numbers the loading and moves its lines from the warehouse to the vehicle. When the
 * warehouse is short nothing is posted: the result has status 'draft' and the short lines.
 */
export async function postLoading(loadingId: string): Promise<LoadingActionResult> {
  return (await postCall({ loadingId })).data;
}

/** Cancels a posted loading from which nothing has been sold; the goods return to the warehouse. */
export async function cancelLoading(
  loadingId: string,
  reason: string,
): Promise<LoadingActionResult> {
  return (await cancelCall({ loadingId, reason })).data;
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

/** A readable message for a failed loading call. */
export function loadingErrorMessage(error: unknown): string {
  const { code, message, details } = errorParts(error);
  const info = isRecord(details) ? details : {};
  const reason = readText(info, 'code');

  if (reason === 'sold_since_loading') return t('loading.error.soldSince');
  if (reason === 'rep_unavailable') return t('loading.error.repUnavailable');
  if (reason === 'rep_day_open') return t('loading.error.repDayOpen');
  if (reason === 'vehicle_day_open') return t('loading.error.vehicleDayOpen');
  if (reason === 'vehicle_stock_short') return t('loading.error.vehicleShort');
  if (reason === 'vehicle_unavailable') return t('loading.error.vehicleUnavailable');
  if (reason === 'vehicle_not_owned') return t('loading.error.vehicleNotOwned');
  if (reason === 'wrong_status')
    return t('loading.error.wrongStatus', { status: readText(info, 'status') });

  switch (code) {
    case 'permission-denied':
      return t('loading.error.permission');
    case 'unauthenticated':
      return t('loading.error.signIn');
    case 'unavailable':
    case 'deadline-exceeded':
      return t('loading.error.network');
    default:
      return message || t('error.generic');
  }
}

/** One line of text per short line: "Tea 400g: 2 cases + 5 pcs short (warehouse has 1 case)". */
export function shortLineText(line: ShortLine, packSize = 1, unit: BaseUnit = 'pcs'): string {
  return t('loading.short.line', {
    name: line.name,
    short: formatQuantity(line.short, packSize, unit),
    available: formatQuantity(line.available, packSize, unit),
    requested: formatQuantity(line.requested, packSize, unit),
  });
}

/** Reads the short lines of an untyped callable result. */
export function readShortLines(raw: unknown): ShortLine[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[]).flatMap((entry) => {
    if (!isRecord(entry)) return [];
    return [
      {
        productId: readText(entry, 'productId'),
        name: readText(entry, 'name'),
        available: readInt(entry, 'available'),
        requested: readInt(entry, 'requested'),
        short: readInt(entry, 'short'),
      },
    ];
  });
}
