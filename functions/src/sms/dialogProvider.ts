import { SmsProviderError, type SmsProvider, type SmsSendResult } from './provider';

/**
 * Dialog adapter. Every detail of the wire format lives in the three small
 * functions below (number format, request, response) so that confirming or
 * changing one against Dialog's documentation touches nothing else. The
 * endpoint and the API key are configuration, never constants: see
 * functions/src/sms/README.md, which lists each detail that still needs
 * confirming against Dialog's own documentation.
 */

export type DialogConfig = {
  /** Full send URL, from the DIALOG_SMS_ENDPOINT parameter. */
  endpoint: string;
  /** From the DIALOG_SMS_API_KEY parameter. */
  apiKey: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

const DEFAULT_TIMEOUT_MS = 15_000;

/** +947XXXXXXXX to the number format sent to Dialog (94XXXXXXXXX, no plus). */
export function toDialogNumber(e164: string): string {
  return e164.replace(/^\+/, '');
}

export type DialogRequest = { headers: Record<string, string>; body: string };

export function buildDialogRequest(
  config: Pick<DialogConfig, 'apiKey'>,
  to: string,
  text: string,
  senderId: string,
): DialogRequest {
  const payload: Record<string, unknown> = {
    message: text,
    destinationAddresses: [toDialogNumber(to)],
  };
  if (senderId !== '') payload.sourceAddress = senderId;
  return {
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify(payload),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const ID_KEYS = ['messageId', 'message_id', 'requestId', 'request_id', 'transaction_id', 'id'];

/** The gateway's id for the message, from a JSON body; empty when the body has none. */
export function parseDialogMessageId(body: unknown): string {
  const sources: unknown[] = isRecord(body) ? [body, body.data, body.result] : [];
  for (const source of sources) {
    if (!isRecord(source)) continue;
    for (const key of ID_KEYS) {
      const value = source[key];
      if (typeof value === 'string' && value !== '') return value;
      if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    }
  }
  return '';
}

/** Whether a failed HTTP status is worth retrying: throttling, timeouts and gateway errors are. */
export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

export class DialogProvider implements SmsProvider {
  readonly name = 'dialog';
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly config: DialogConfig) {
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async send(to: string, text: string, senderId: string): Promise<SmsSendResult> {
    if (this.config.endpoint === '' || this.config.apiKey === '') {
      throw new SmsProviderError('The Dialog SMS endpoint or API key is not configured.', false);
    }
    const request = buildDialogRequest(this.config, to, text, senderId);
    let response: Response;
    try {
      response = await this.fetchImpl(this.config.endpoint, {
        method: 'POST',
        headers: request.headers,
        body: request.body,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown error';
      throw new SmsProviderError(`Could not reach Dialog: ${reason}`, true);
    }
    const raw = await response.text().catch(() => '');
    if (!response.ok) {
      throw new SmsProviderError(
        `Dialog answered ${response.status}: ${raw.slice(0, 200)}`.trim(),
        isRetryableStatus(response.status),
      );
    }
    let parsed: unknown;
    try {
      parsed = raw === '' ? null : JSON.parse(raw);
    } catch {
      parsed = null;
    }
    return { messageId: parseDialogMessageId(parsed), status: 'sent' };
  }
}
