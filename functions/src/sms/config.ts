import { defineString } from 'firebase-functions/params';
import { DialogProvider } from './dialogProvider';
import type { SmsProvider, SmsSendResult } from './provider';

/**
 * Provider configuration, all plain parameters read from functions/.env.<project>
 * (Secret Manager is not used for now, so deploys need no extra API). The values
 * live only on the server and never reach the client. To move the API key and the
 * token back into Secret Manager later, swap defineString for defineSecret and list
 * them in SENDING_SECRETS and the receipt function.
 */
export const DIALOG_SMS_API_KEY = defineString('DIALOG_SMS_API_KEY', { default: '' });
export const DIALOG_DLR_TOKEN = defineString('DIALOG_DLR_TOKEN', { default: '' });
export const DIALOG_SMS_ENDPOINT = defineString('DIALOG_SMS_ENDPOINT', { default: '' });

/**
 * SMS_PROVIDER=fake swaps the gateway for a recorder, but only inside the
 * Functions emulator (it is ignored when deployed), so end-to-end tests can
 * check what would be sent without a gateway and production can never be
 * switched to it by a stray setting.
 */
const SMS_PROVIDER = defineString('SMS_PROVIDER', { default: 'dialog' });

/** Accepts every message and returns a fake message id. The sent message is the smsLog document itself. */
export class EmulatorFakeProvider implements SmsProvider {
  readonly name = 'fake';
  private count = 0;
  send(): Promise<SmsSendResult> {
    this.count += 1;
    return Promise.resolve({ messageId: `fake-${Date.now()}-${this.count}`, status: 'sent' });
  }
}

/** Secrets every function that sends a message must bind. None while the key is a plain parameter. */
export const SENDING_SECRETS: never[] = [];

let override: SmsProvider | null = null;

/** Replaces the provider (tests only). Pass null to restore the Dialog provider. */
export function setSmsProviderForTests(provider: SmsProvider | null): void {
  override = provider;
}

/** The provider the deployed functions use. */
export function smsProvider(): SmsProvider {
  if (override) return override;
  if (process.env.FUNCTIONS_EMULATOR === 'true' && SMS_PROVIDER.value() === 'fake') {
    return new EmulatorFakeProvider();
  }
  return new DialogProvider({
    endpoint: DIALOG_SMS_ENDPOINT.value(),
    apiKey: DIALOG_SMS_API_KEY.value(),
  });
}
