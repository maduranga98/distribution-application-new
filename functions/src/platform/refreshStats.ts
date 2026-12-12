import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { adminDb } from '../admin';
import { parseInput } from '../auth/schemas';
import { requireActivePlatformAdmin } from './guard';
import type { CompanyCounts } from './registry';
import { companyIdSchema } from './schemas';
import { refreshCompanyStats } from './stats';

/** Platform admins only. Recounts one company's distributors, reps and invoices now. */
export const refreshCompanyStatsNow = onCall<unknown, Promise<CompanyCounts>>(
  callable('refreshCompanyStatsNow', async (request) => {
    await requireActivePlatformAdmin(request);
    const { companyId } = parseInput(companyIdSchema, request.data);
    const db = adminDb();
    if (!(await db.doc(`companies/${companyId}`).get()).exists) {
      throw new HttpsError('not-found', 'Company not found.');
    }
    return refreshCompanyStats(db, companyId);
  }),
);
