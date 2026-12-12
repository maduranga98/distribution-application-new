import { FieldPath } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { adminDb } from '../admin';
import { parseInput } from '../auth/schemas';
import { auditData } from './audit';
import { requireActivePlatformAdmin } from './guard';
import { supportReadSchema } from './schemas';
import { toJson, type Json } from './serialize';

export type SupportDoc = { id: string; data: Json };

export type SupportReadResult =
  | { target: 'company'; company: SupportDoc; stats: Json | null }
  | { target: string; docs: SupportDoc[]; next: string | null };

/**
 * Platform admins only. Read-only support mode: returns a company's data
 * through the Admin SDK. The platform admin has no companyId claim and the
 * Firestore rules are not relaxed for them; this callable is the only way in,
 * it reads and never writes, it is limited to a whitelist of collections
 * (supportReadSchema) and it records that support looked at the company.
 */
export const platformSupportRead = onCall<unknown, Promise<SupportReadResult>>(
  callable('platformSupportRead', async (request) => {
    const actor = await requireActivePlatformAdmin(request);
    const { companyId, target, after, limit } = parseInput(supportReadSchema, request.data);

    const db = adminDb();
    const companyRef = db.doc(`companies/${companyId}`);

    if (target === 'company') {
      const [company, stats] = await Promise.all([
        companyRef.get(),
        db.doc(`companyStats/${companyId}`).get(),
      ]);
      if (!company.exists) throw new HttpsError('not-found', 'Company not found.');
      // One entry per time support opens a company, not per page.
      await db
        .collection('platformAuditLog')
        .add(auditData({ what: 'support.open', companyId, actor }))
        .catch(() => undefined);
      return {
        target,
        company: { id: company.id, data: toJson(company.data()) },
        stats: stats.exists ? toJson(stats.data()) : null,
      };
    }

    let query = companyRef
      .collection(target)
      .orderBy(FieldPath.documentId())
      .limit(limit + 1);
    if (after) query = query.startAfter(companyRef.collection(target).doc(after));
    const snapshot = await query.get();
    const page = snapshot.docs.slice(0, limit);
    return {
      target,
      docs: page.map((doc) => ({ id: doc.id, data: toJson(doc.data()) })),
      next: snapshot.docs.length > limit ? (page[page.length - 1]?.id ?? null) : null,
    };
  }),
);
