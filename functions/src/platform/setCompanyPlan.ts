import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { adminDb } from '../admin';
import { parseInput, type Plan } from '../auth/schemas';
import { auditData } from './audit';
import { requireActivePlatformAdmin } from './guard';
import { setCompanyPlanSchema } from './schemas';

export type SetCompanyPlanResult = { companyId: string; plan: Plan };

/** Platform admins only. Changes the plan on the company and on its console entry. */
export const setCompanyPlan = onCall<unknown, Promise<SetCompanyPlanResult>>(
  callable('setCompanyPlan', async (request) => {
    const actor = await requireActivePlatformAdmin(request);
    const { companyId, plan } = parseInput(setCompanyPlanSchema, request.data);

    const db = adminDb();
    const companyRef = db.doc(`companies/${companyId}`);
    const company = await companyRef.get();
    if (!company.exists) throw new HttpsError('not-found', 'Company not found.');
    const previous: unknown = company.get('plan');

    const batch = db.batch();
    batch.update(companyRef, { plan, planChangedAt: FieldValue.serverTimestamp() });
    batch.set(
      db.doc(`platformCompanies/${companyId}`),
      { plan, updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
    batch.set(
      db.collection('platformAuditLog').doc(),
      auditData({
        what: 'company.plan',
        companyId,
        actor,
        detail: { from: typeof previous === 'string' ? previous : '', to: plan },
      }),
    );
    await batch.commit();
    return { companyId, plan };
  }),
);
