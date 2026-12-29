import { randomInt } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { companiesWithRepCode } from './findRepCompanies';
import { reserveRepCode } from './repCodes';

const ATTEMPTS = 30;

/** Four digits without a leading zero: typed on a number pad, never mistaken for a word. */
export function randomRepCode(): string {
  return String(randomInt(1000, 10_000));
}

/**
 * Reserves an automatically made rep code for this company. Codes no other
 * company uses are preferred, because the rep app finds the company from the
 * code alone; after half the attempts any code free in this company will do.
 */
export async function reserveGeneratedRepCode(
  db: Firestore,
  companyId: string,
  uid: string,
  next: () => string = randomRepCode,
): Promise<string> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const code = next();
    if (attempt < ATTEMPTS / 2 && (await companiesWithRepCode(db, code)).length > 0) continue;
    try {
      await reserveRepCode(db, companyId, code, uid);
      return code;
    } catch (error) {
      if (!(error instanceof HttpsError) || error.code !== 'already-exists') throw error;
    }
  }
  throw new HttpsError('resource-exhausted', 'Could not make a rep code. Type one instead.');
}
