import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import { t } from '../lib/i18n';
import { isRecord } from '../lib/readers';

export type SetCreditHoldResult = { customerId: string; hold: boolean; alreadyDone: boolean };

export type SendRemindersResult = {
  queued: number;
  alreadyQueued: number;
  skipped: { customerId: string; reason: string }[];
};

const holdCall = httpsCallable<
  { customerId: string; hold: boolean; reason?: string },
  SetCreditHoldResult
>(functions, 'setCreditHold');
const remindCall = httpsCallable<{ customerIds: string[]; requestId: string }, SendRemindersResult>(
  functions,
  'sendCreditReminders',
);

/** Puts a shop on credit hold (with a reason) or takes it off. */
export async function setCreditHold(
  customerId: string,
  hold: boolean,
  reason: string,
): Promise<SetCreditHoldResult> {
  const payload = hold ? { customerId, hold, reason } : { customerId, hold };
  return (await holdCall(payload)).data;
}

/** Queues one credit.reminder SMS per shop. The same requestId never queues a shop twice. */
export async function sendCreditReminders(
  customerIds: readonly string[],
  requestId: string,
): Promise<SendRemindersResult> {
  return (await remindCall({ customerIds: [...customerIds], requestId })).data;
}

/** A readable message for a failed credit call. */
export function creditErrorMessage(error: unknown): string {
  const source = isRecord(error) ? error : {};
  const details = isRecord(source.details) ? source.details : {};
  switch (details.code) {
    case 'reason_required':
      return t('credit.error.reason');
    case 'forbidden':
      return t('credit.error.forbidden');
    case 'not_found':
      return t('credit.error.notFound');
    case 'sms_off':
      return t('credit.error.smsOff');
    default:
      return typeof source.message === 'string' && source.message !== ''
        ? source.message
        : t('error.generic');
  }
}
