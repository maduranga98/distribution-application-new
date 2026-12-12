import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { adminDb } from '../admin';
import { COMPANY_STATS, type CompanyCounts } from './registry';

/**
 * companyStats/{companyId}: distributor, rep and invoice counts for the
 * platform console. Distributors and reps are recounted (they are few) when
 * one changes; invoices are counted up once per created invoice, with a marker
 * so a retried trigger never counts twice, and recounted nightly so any drift
 * heals. The markers carry `expireAt`: add a Firestore TTL policy on the
 * `events` collection group, field `expireAt`, to have them cleaned up.
 */

const COMPANY = 'companies/{companyId}';
const MARKER_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Exact counts from the company's data, using aggregation queries (no documents are read). */
export async function countCompany(db: Firestore, companyId: string): Promise<CompanyCounts> {
  const company = db.collection('companies').doc(companyId);
  const [distributors, reps, invoices] = await Promise.all([
    company.collection('distributors').where('active', '==', true).count().get(),
    company
      .collection('users')
      .where('role', '==', 'rep')
      .where('active', '==', true)
      .count()
      .get(),
    company.collection('invoices').count().get(),
  ]);
  return {
    distributors: distributors.data().count,
    reps: reps.data().count,
    invoices: invoices.data().count,
  };
}

/** Recounts some or all of the figures and stores them. */
export async function refreshCompanyStats(
  db: Firestore,
  companyId: string,
  only?: readonly (keyof CompanyCounts)[],
): Promise<CompanyCounts> {
  const counts = await countCompany(db, companyId);
  const fields: Partial<CompanyCounts> = {};
  for (const key of only ?? (['distributors', 'reps', 'invoices'] as const)) {
    fields[key] = counts[key];
  }
  await db
    .doc(`${COMPANY_STATS}/${companyId}`)
    .set({ companyId, ...fields, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return counts;
}

/** Whether a write changed whether a document counts: it exists, and is active. */
export function countedChanged(
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown> | undefined,
  extra: (data: Record<string, unknown>) => boolean = () => true,
): boolean {
  const counted = (data: Record<string, unknown> | undefined) =>
    data !== undefined && data.active === true && extra(data);
  return counted(before) !== counted(after);
}

export const onCompanyDistributorWritten = onDocumentWritten(
  { document: `${COMPANY}/distributors/{distributorId}`, retry: true },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!countedChanged(before, after)) return;
    await refreshCompanyStats(adminDb(), event.params.companyId, ['distributors']);
  },
);

export const onCompanyUserWritten = onDocumentWritten(
  { document: `${COMPANY}/users/{uid}`, retry: true },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    const isRep = (data: Record<string, unknown>) => data.role === 'rep';
    if (!countedChanged(before, after, isRep)) return;
    await refreshCompanyStats(adminDb(), event.params.companyId, ['reps']);
  },
);

export const onCompanyInvoiceCreated = onDocumentCreated(
  { document: `${COMPANY}/invoices/{invoiceId}`, retry: true },
  async (event) => {
    const db = adminDb();
    const { companyId } = event.params;
    const marker = db.doc(`${COMPANY_STATS}/${companyId}/events/${event.id}`);
    const stats = db.doc(`${COMPANY_STATS}/${companyId}`);
    await db.runTransaction(async (tx) => {
      if ((await tx.get(marker)).exists) return;
      tx.create(marker, {
        expireAt: new Date(Date.now() + MARKER_TTL_MS),
        invoiceId: event.params.invoiceId,
      });
      tx.set(
        stats,
        { companyId, invoices: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() },
        { merge: true },
      );
    });
  },
);

/** Recounts every registered company, a few at a time. */
export async function refreshAllCompanyStats(
  db: Firestore,
): Promise<{ done: number; failed: number }> {
  const ids = (await db.collection('platformCompanies').select().get()).docs.map((doc) => doc.id);
  let done = 0;
  let failed = 0;
  for (let index = 0; index < ids.length; index += 5) {
    const results = await Promise.allSettled(
      ids.slice(index, index + 5).map((id) => refreshCompanyStats(db, id)),
    );
    for (const [position, result] of results.entries()) {
      if (result.status === 'fulfilled') done += 1;
      else {
        failed += 1;
        logger.error('Company stats recount failed', {
          companyId: ids[index + position],
          error: result.reason,
        });
      }
    }
  }
  return { done, failed };
}

export const nightlyCompanyStats = onSchedule(
  { schedule: '15 2 * * *', timeZone: 'Asia/Colombo', timeoutSeconds: 540 },
  async () => {
    const result = await refreshAllCompanyStats(adminDb());
    logger.info('Company stats recounted', result);
  },
);
