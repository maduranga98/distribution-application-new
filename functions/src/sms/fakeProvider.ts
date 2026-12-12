import { SmsProviderError, type SmsProvider, type SmsSendResult } from './provider';

export type FakeOutcome = 'ok' | 'transient' | 'permanent';

export type FakeCall = { to: string; text: string; senderId: string };

/**
 * A scripted provider for tests. Each call takes the next outcome from the
 * script (the last one repeats), records what it was asked to send, and
 * returns or throws accordingly.
 */
export class FakeProvider implements SmsProvider {
  readonly name = 'fake';
  readonly calls: FakeCall[] = [];
  private index = 0;

  constructor(private readonly script: readonly FakeOutcome[] = ['ok']) {}

  send(to: string, text: string, senderId: string): Promise<SmsSendResult> {
    this.calls.push({ to, text, senderId });
    const outcome = this.script[Math.min(this.index, this.script.length - 1)] ?? 'ok';
    this.index += 1;
    if (outcome === 'transient') {
      return Promise.reject(new SmsProviderError('Gateway timed out', true));
    }
    if (outcome === 'permanent') {
      return Promise.reject(new SmsProviderError('Number rejected by gateway', false));
    }
    return Promise.resolve({ messageId: `fake-${this.calls.length}`, status: 'sent' });
  }
}
