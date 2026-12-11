/** The seam between the SMS service and a gateway. Swap the implementation, not the callers. */

export type SmsSendResult = {
  messageId: string;
  /** 'sent' once the gateway has accepted the message; 'delivered' only if it says so at once. */
  status: 'sent' | 'delivered';
};

export interface SmsProvider {
  /** Provider name stored on the log, e.g. 'dialog'. */
  readonly name: string;
  /**
   * Sends one message. `to` is +947XXXXXXXX; an empty `senderId` means the provider default.
   * Throws SmsProviderError on failure.
   */
  send(to: string, text: string, senderId: string): Promise<SmsSendResult>;
}

/** A failed send. `retryable` is false when trying again cannot help (bad number, bad credentials). */
export class SmsProviderError extends Error {
  readonly retryable: boolean;

  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = 'SmsProviderError';
    this.retryable = retryable;
  }
}
