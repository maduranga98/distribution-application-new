import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import { t } from '../lib/i18n';

export type DepositResult = { entryId: string; alreadyDone: boolean };
export type CloseDayResult = {
  date: string;
  opening: number;
  closing: number;
  counted: number;
  difference: number;
};

const depositCall = httpsCallable<
  { amount: number; bank: string; date: string; reference: string; requestId: string },
  DepositResult
>(functions, 'recordBankDeposit');
const closeCall = httpsCallable<{ date: string; counted: number }, CloseDayResult>(
  functions,
  'closeCashDay',
);

/** Cash taken to the bank. `requestId` is chosen once per deposit so a retry cannot book it twice. */
export async function recordBankDeposit(input: {
  amount: number;
  bank: string;
  date: string;
  reference: string;
  requestId: string;
}): Promise<DepositResult> {
  return (await depositCall(input)).data;
}

/** Records the cash counted for a day against the book's closing cash. */
export async function closeCashDay(date: string, counted: number): Promise<CloseDayResult> {
  return (await closeCall({ date, counted })).data;
}

/** A readable message for a failed cash book call. */
export function cashbookErrorMessage(error: unknown): string {
  const source = (typeof error === 'object' && error !== null ? error : {}) as {
    code?: unknown;
    message?: unknown;
  };
  const code = typeof source.code === 'string' ? source.code.replace(/^functions\//, '') : '';
  switch (code) {
    case 'permission-denied':
      return t('cashbook.error.permission');
    case 'unauthenticated':
      return t('cashbook.error.signIn');
    case 'unavailable':
    case 'deadline-exceeded':
      return t('cashbook.error.network');
    case 'invalid-argument':
      return typeof source.message === 'string' && source.message !== ''
        ? source.message
        : t('cashbook.error.generic');
    default:
      return t('cashbook.error.generic');
  }
}
