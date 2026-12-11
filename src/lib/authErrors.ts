import type { MessageKey } from './i18n';

/** The Firebase error code (for example "auth/invalid-credential"), if the error has one. */
export function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const { code } = error as { code: unknown };
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

/**
 * The message for a sign-in or reset failure. Wrong password and unknown
 * account share one message so the form does not reveal which accounts exist.
 */
export function authErrorKey(code: string | undefined): MessageKey {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      return 'auth.error.invalidCredentials';
    case 'auth/user-disabled':
      return 'auth.error.disabled';
    case 'auth/too-many-requests':
      return 'auth.error.tooManyRequests';
    case 'auth/network-request-failed':
      return 'auth.error.network';
    default:
      return 'auth.error.generic';
  }
}

/** Only same-origin absolute paths are valid post-login destinations. */
export function safeRedirectPath(value: unknown): string {
  if (typeof value !== 'string') return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  if (value === '/login' || value === '/forgot-password') return '/';
  return value;
}
