import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import { t } from '../lib/i18n';
import { isRecord } from '../lib/readers';

export type SmsActionResult = {
  logId: string;
  outcome: 'sent' | 'retry' | 'failed' | 'skipped' | 'invalid_number';
};

const resendCall = httpsCallable<{ logId: string }, SmsActionResult>(functions, 'resendSms');
const testCall = httpsCallable<{ to: string }, SmsActionResult>(functions, 'sendTestSms');

/** Sends a failed message again (owner or manager). */
export async function resendSms(logId: string): Promise<SmsActionResult> {
  return (await resendCall({ logId })).data;
}

/** Sends one test message to one number (owner only). */
export async function sendTestSms(to: string): Promise<SmsActionResult> {
  return (await testCall({ to })).data;
}

/** A readable message for a failed SMS call. */
export function smsErrorMessage(error: unknown): string {
  const source = isRecord(error) ? error : {};
  const details = isRecord(source.details) ? source.details : {};
  switch (details.code) {
    case 'invalid_number':
      return t('sms.error.invalidNumber');
    case 'not_failed':
      return t('sms.error.notFailed');
    case 'forbidden':
      return t('sms.error.forbidden');
    default:
      return typeof source.message === 'string' && source.message !== ''
        ? source.message
        : t('error.generic');
  }
}
