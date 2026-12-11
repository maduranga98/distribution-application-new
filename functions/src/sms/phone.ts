/**
 * Sri Lankan mobile numbers. Everything is stored as +947XXXXXXXX; only the
 * provider adapter converts to whatever the SMS gateway wants on the wire.
 */

/**
 * 07XXXXXXXX, 7XXXXXXXX, 947XXXXXXXX, +947XXXXXXXX and 00947XXXXXXXX (spaces,
 * dashes and brackets ignored) to +947XXXXXXXX. Null when it is not a mobile number.
 */
export function normalizeLkMobile(input: string): string | null {
  const compact = input.trim().replace(/[\s()-]/g, '');
  let national: string | null = null;
  if (/^07\d{8}$/.test(compact)) national = compact.slice(1);
  else if (/^\+947\d{8}$/.test(compact)) national = compact.slice(3);
  else if (/^00947\d{8}$/.test(compact)) national = compact.slice(4);
  else if (/^947\d{8}$/.test(compact)) national = compact.slice(2);
  else if (/^7\d{8}$/.test(compact)) national = compact;
  return national ? `+94${national}` : null;
}
