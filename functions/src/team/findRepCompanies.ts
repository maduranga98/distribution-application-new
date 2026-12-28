import type { Firestore } from 'firebase-admin/firestore';
import { onCall } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { adminDb } from '../admin';
import { parseInput } from '../auth/schemas';
import { callable } from '../observe/log';
import { REP_CODE_PATTERN } from './repCode';

const schema = z.object({
  repCode: z.string().trim().toUpperCase().pipe(z.string().regex(REP_CODE_PATTERN)),
});

/** Rep codes are unique per company only, so one code can be in several. */
export const MAX_REP_COMPANIES = 10;

export async function companiesWithRepCode(db: Firestore, repCode: string): Promise<string[]> {
  const found = await db
    .collectionGroup('repCodes')
    .where('repCode', '==', repCode)
    .limit(MAX_REP_COMPANIES)
    .get();
  return found.docs.flatMap((doc) => doc.ref.parent.parent?.id ?? []);
}

/**
 * Called before sign-in, so it needs no auth. A rep types only their code and
 * password; the app builds the login email for each company returned here and
 * the password decides which one is theirs. Nothing but company ids leaves.
 */
export const findRepCompanies = onCall<unknown, Promise<{ companyIds: string[] }>>(
  callable('findRepCompanies', async (request) => {
    const { repCode } = parseInput(schema, request.data);
    return { companyIds: await companiesWithRepCode(adminDb(), repCode) };
  }),
);
