import { defineSecret, defineString } from 'firebase-functions/params';
import { DialogProvider } from './dialogProvider';
import type { SmsProvider } from './provider';

/**
 * Provider configuration. The API key and the delivery-receipt token are
 * Secret Manager secrets (`firebase functions:secrets:set DIALOG_SMS_API_KEY`),
 * bound only to the functions that need them. The endpoint is a plain
 * parameter. Nothing here reaches the client.
 */
export const DIALOG_SMS_API_KEY = defineSecret('DIALOG_SMS_API_KEY');
export const DIALOG_DLR_TOKEN = defineSecret('DIALOG_DLR_TOKEN');
export const DIALOG_SMS_ENDPOINT = defineString('DIALOG_SMS_ENDPOINT', { default: '' });

/** Secrets every function that sends a message must bind. */
export const SENDING_SECRETS = [DIALOG_SMS_API_KEY];

let override: SmsProvider | null = null;

/** Replaces the provider (tests only). Pass null to restore the Dialog provider. */
export function setSmsProviderForTests(provider: SmsProvider | null): void {
  override = provider;
}

/** The provider the deployed functions use. */
export function smsProvider(): SmsProvider {
  if (override) return override;
  return new DialogProvider({
    endpoint: DIALOG_SMS_ENDPOINT.value(),
    apiKey: DIALOG_SMS_API_KEY.value(),
  });
}
