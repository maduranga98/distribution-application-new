/**
 * One sign-in box takes a username or an email. A username is an Auth address on
 * USERNAME_DOMAIN, so nothing is looked up before sign-in and nobody can learn
 * from the page whether an account exists. Mirrors functions/src/auth/signInName.ts.
 */
export const USERNAME_DOMAIN = 'login.distroman.local';
export const USERNAME_PATTERN = /^[a-z][a-z0-9._-]{2,29}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The Auth address for what a person typed. */
export function toAuthEmail(input: string): string {
  const value = input.trim().toLowerCase();
  return value.includes('@') ? value : `${value}@${USERNAME_DOMAIN}`;
}

/** What a person types to sign in to the account with this Auth address. */
export function signInName(authEmail: string): string {
  const suffix = `@${USERNAME_DOMAIN}`;
  return authEmail.endsWith(suffix) ? authEmail.slice(0, -suffix.length) : authEmail;
}

/** Whether a new account can use this: a username, or an email that is not reserved. */
export function isSignInName(input: string): boolean {
  const value = input.trim().toLowerCase();
  if (value.includes('@')) return EMAIL_PATTERN.test(value) && !value.endsWith('.local');
  return USERNAME_PATTERN.test(value);
}

/** The callable field for a valid sign-in name. */
export function signInField(input: string): { email: string } | { username: string } {
  const value = input.trim().toLowerCase();
  return value.includes('@') ? { email: value } : { username: value };
}
