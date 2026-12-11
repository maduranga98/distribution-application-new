import { describe, expect, it } from 'vitest';
import { authErrorKey, errorCode, safeRedirectPath } from './authErrors';

describe('authErrorKey', () => {
  it('gives wrong password and unknown account the same message', () => {
    expect(authErrorKey('auth/wrong-password')).toBe('auth.error.invalidCredentials');
    expect(authErrorKey('auth/user-not-found')).toBe('auth.error.invalidCredentials');
    expect(authErrorKey('auth/invalid-credential')).toBe('auth.error.invalidCredentials');
  });

  it('maps disabled, throttled and offline states', () => {
    expect(authErrorKey('auth/user-disabled')).toBe('auth.error.disabled');
    expect(authErrorKey('auth/too-many-requests')).toBe('auth.error.tooManyRequests');
    expect(authErrorKey('auth/network-request-failed')).toBe('auth.error.network');
  });

  it('falls back to a generic message', () => {
    expect(authErrorKey(undefined)).toBe('auth.error.generic');
    expect(authErrorKey('auth/internal-error')).toBe('auth.error.generic');
  });
});

describe('errorCode', () => {
  it('reads a string code from an error-like value', () => {
    expect(errorCode({ code: 'auth/user-disabled' })).toBe('auth/user-disabled');
    expect(errorCode(new Error('plain'))).toBeUndefined();
    expect(errorCode(null)).toBeUndefined();
  });
});

describe('safeRedirectPath', () => {
  it('keeps same-origin paths', () => {
    expect(safeRedirectPath('/orders?status=open')).toBe('/orders?status=open');
  });

  it('rejects external, protocol-relative and auth paths', () => {
    expect(safeRedirectPath('https://evil.example')).toBe('/');
    expect(safeRedirectPath('//evil.example')).toBe('/');
    expect(safeRedirectPath('/login')).toBe('/');
    expect(safeRedirectPath(undefined)).toBe('/');
  });
});
