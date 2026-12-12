/** Small pure helpers shared by the platform functions. */

/**
 * The key two company names are compared by: letters and digits only (any
 * script), lower case, runs of anything else collapsed to one hyphen. "Acme
 * Foods  (Pvt) Ltd." and "acme foods pvt ltd" are the same company. The key is
 * safe to use as a Firestore document id. The browser keeps a copy of this in
 * src/lib/platform.ts; keep the two in step.
 */
export function companyNameKey(name: string): string {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

/** Whether the runtime knows this IANA time zone, e.g. "Asia/Colombo". */
export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** HTML-escapes text for the invite email. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
