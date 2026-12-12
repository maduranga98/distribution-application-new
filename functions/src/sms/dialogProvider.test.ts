import { describe, expect, it } from 'vitest';
import {
  DialogProvider,
  buildDialogRequest,
  isRetryableStatus,
  parseDialogMessageId,
  toDialogNumber,
} from './dialogProvider';
import { SmsProviderError } from './provider';

function reply(status: number, body: string): typeof fetch {
  return () => Promise.resolve(new Response(body, { status }));
}

const config = { endpoint: 'https://sms.example.test/send', apiKey: 'secret-key' };

describe('DialogProvider', () => {
  it('formats the number and omits the sender when empty', () => {
    expect(toDialogNumber('+94771234567')).toBe('94771234567');
    const request = buildDialogRequest(config, '+94771234567', 'Hello', '');
    expect(JSON.parse(request.body)).toEqual({
      message: 'Hello',
      destinationAddresses: ['94771234567'],
    });
    expect(request.headers.Authorization).toBe('Bearer secret-key');
  });

  it('includes the sender id when set', () => {
    const request = buildDialogRequest(config, '+94771234567', 'Hello', 'ACME');
    expect(JSON.parse(request.body)).toMatchObject({ sourceAddress: 'ACME' });
  });

  it('reads the message id from several shapes', () => {
    expect(parseDialogMessageId({ messageId: 'm1' })).toBe('m1');
    expect(parseDialogMessageId({ data: { requestId: 42 } })).toBe('42');
    expect(parseDialogMessageId({ other: true })).toBe('');
    expect(parseDialogMessageId(null)).toBe('');
  });

  it('returns the id on success', async () => {
    const provider = new DialogProvider({
      ...config,
      fetchImpl: reply(200, '{"messageId":"abc"}'),
    });
    await expect(provider.send('+94771234567', 'Hi', '')).resolves.toEqual({
      messageId: 'abc',
      status: 'sent',
    });
  });

  it('marks server errors retryable and client errors permanent', async () => {
    expect(isRetryableStatus(503)).toBe(true);
    expect(isRetryableStatus(429)).toBe(true);
    expect(isRetryableStatus(400)).toBe(false);
    const down = new DialogProvider({ ...config, fetchImpl: reply(503, 'busy') });
    await expect(down.send('+94771234567', 'Hi', '')).rejects.toMatchObject({ retryable: true });
    const bad = new DialogProvider({ ...config, fetchImpl: reply(400, 'bad number') });
    await expect(bad.send('+94771234567', 'Hi', '')).rejects.toMatchObject({ retryable: false });
  });

  it('treats a network failure as retryable and missing config as permanent', async () => {
    const offline = new DialogProvider({
      ...config,
      fetchImpl: () => Promise.reject(new Error('socket hang up')),
    });
    await expect(offline.send('+94771234567', 'Hi', '')).rejects.toMatchObject({ retryable: true });
    const unset = new DialogProvider({ endpoint: '', apiKey: '' });
    const error = await unset.send('+94771234567', 'Hi', '').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SmsProviderError);
    expect((error as SmsProviderError).retryable).toBe(false);
  });
});
