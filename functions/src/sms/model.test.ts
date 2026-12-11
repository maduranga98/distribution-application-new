import { describe, expect, it } from 'vitest';
import { MAX_ATTEMPTS, afterFailure } from './model';

const now = new Date('2026-12-11T10:00:00Z');

describe('afterFailure', () => {
  it('backs off 5 minutes, 30 minutes, then 2 hours', () => {
    expect(afterFailure(1, true, now)).toEqual({
      status: 'queued',
      retryAt: new Date('2026-12-11T10:05:00Z'),
    });
    expect(afterFailure(2, true, now)).toEqual({
      status: 'queued',
      retryAt: new Date('2026-12-11T10:30:00Z'),
    });
    expect(afterFailure(3, true, now)).toEqual({
      status: 'queued',
      retryAt: new Date('2026-12-11T12:00:00Z'),
    });
  });

  it('fails for good after the last retry', () => {
    expect(MAX_ATTEMPTS).toBe(4);
    expect(afterFailure(4, true, now)).toEqual({ status: 'failed', retryAt: null });
  });

  it('fails at once when the error is permanent', () => {
    expect(afterFailure(1, false, now)).toEqual({ status: 'failed', retryAt: null });
  });
});
