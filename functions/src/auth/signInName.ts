/**
 * Distributor and staff logins may use a username instead of an email. Firebase
 * Auth needs an address, so a username is stored as {username}@USERNAME_DOMAIN.
 * The web app builds the same address from what was typed (src/lib/signInName.ts),
 * so nothing is looked up before sign-in, and Auth keeps usernames unique across
 * all companies.
 */
export const USERNAME_DOMAIN = 'login.distroman.local';

/** Starts with a letter, so a username is never mistaken for a rep code. */
export const USERNAME_PATTERN = /^[a-z][a-z0-9._-]{2,29}$/;

export function usernameEmail(username: string): string {
  return `${username}@${USERNAME_DOMAIN}`;
}
