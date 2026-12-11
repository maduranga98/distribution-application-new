import { describe, expect, it } from 'vitest';
import { signInTime } from './listSignIns';

describe('signInTime', () => {
  const created = 'Fri, 11 Dec 2026 09:00:00 GMT';

  it('is null when the user never signed in', () => {
    expect(signInTime({ creationTime: created, lastSignInTime: '' })).toBeNull();
  });

  it('is null when Auth reports the creation time as the last sign-in', () => {
    expect(signInTime({ creationTime: created, lastSignInTime: created })).toBeNull();
  });

  it('gives a later sign-in as ISO time', () => {
    expect(
      signInTime({ creationTime: created, lastSignInTime: 'Fri, 11 Dec 2026 10:30:00 GMT' }),
    ).toBe('2026-12-11T10:30:00.000Z');
  });

  it('ignores a malformed time', () => {
    expect(signInTime({ creationTime: created, lastSignInTime: 'never' })).toBeNull();
  });
});
