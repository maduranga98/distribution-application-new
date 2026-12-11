/** Rep codes: three or four uppercase letters or digits, used in invoice numbers. */
export const REP_CODE_PATTERN = /^[A-Z0-9]{3,4}$/;

/** Trims and upper-cases a typed rep code. */
export function normalizeRepCode(input: string): string {
  return input.trim().toUpperCase();
}

export function isValidRepCode(code: string): boolean {
  return REP_CODE_PATTERN.test(code);
}

/**
 * The synthetic Auth email a rep signs in with: {repCode}@{companyId}.rep.local,
 * lower-cased because Firebase Auth lower-cases emails. People only ever see
 * the rep code. The rep app builds the same address from the code and the company.
 */
export function repLoginEmail(companyId: string, repCode: string): string {
  return `${repCode.toLowerCase()}@${companyId.toLowerCase()}.rep.local`;
}

/** Invoice number, e.g. formatInvoiceNumber('ABC', 123) is 'INV-ABC-000123'. */
export function formatInvoiceNumber(repCode: string, sequence: number): string {
  return `INV-${repCode}-${String(sequence).padStart(6, '0')}`;
}
