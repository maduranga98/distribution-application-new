import {
  FieldPath,
  FieldValue,
  type Firestore,
  type QueryDocumentSnapshot,
} from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { adminDb } from '../admin';
import { textOf } from '../billing/plan';
import { colomboToday } from '../orders/billing';
import { planChequeReminders, type PendingCheque } from './chequeRemindersPlan';

/**
 * chequeReminders, every day at 07:30 Colombo time. For each distributor it
 * writes a notification listing the cheques that fall due today and tomorrow,
 * and another for cheques still 'received' more than 7 days after their date.
 * The ids are built from the distributor and the day, so a retried run writes
 * each once. Shops are not texted.
 */

const PAGE_SIZE = 500;
const ALREADY_EXISTS = 6;

function isAlreadyExists(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === ALREADY_EXISTS
  );
}

async function pendingCheques(companyId: string, db: Firestore): Promise<PendingCheque[]> {
  const query = db
    .collection(`companies/${companyId}/payments`)
    .where('method', '==', 'cheque')
    .where('status', '==', 'received');
  const cheques: PendingCheque[] = [];
  let last: QueryDocumentSnapshot | undefined;
  for (;;) {
    const ordered = query.orderBy(FieldPath.documentId()).limit(PAGE_SIZE);
    const snapshot = await (last ? ordered.startAfter(last) : ordered).get();
    for (const doc of snapshot.docs) {
      cheques.push({
        id: doc.id,
        distributorId: textOf(doc.get('distributorId')),
        chequeDate: textOf(doc.get('chequeDate')),
      });
    }
    if (snapshot.size < PAGE_SIZE) return cheques;
    last = snapshot.docs[snapshot.docs.length - 1];
  }
}

/** Writes the reminders of one company as of `today`. Returns how many notifications were created. */
export async function runChequeReminders(
  companyId: string,
  today: string,
  db: Firestore = adminDb(),
): Promise<number> {
  const reminders = planChequeReminders({ today, cheques: await pendingCheques(companyId, db) });
  let created = 0;
  for (const reminder of reminders) {
    try {
      await db.doc(`companies/${companyId}/notifications/${reminder.id}`).create({
        kind: 'cheques',
        type: reminder.type,
        audience: 'distributor',
        distributorId: reminder.distributorId,
        count: reminder.count,
        dueToday: reminder.dueToday,
        dueTomorrow: reminder.dueTomorrow,
        stale: reminder.stale,
        chequeIds: reminder.chequeIds,
        createdAt: FieldValue.serverTimestamp(),
      });
      created += 1;
    } catch (error) {
      if (!isAlreadyExists(error)) throw error;
    }
  }
  return created;
}

export const chequeReminders = onSchedule(
  {
    schedule: '30 7 * * *',
    timeZone: 'Asia/Colombo',
    timeoutSeconds: 540,
    memory: '512MiB',
  },
  async () => {
    const db = adminDb();
    const today = colomboToday(new Date());
    const companies = await db.collection('companies').select().get();
    for (const company of companies.docs) {
      try {
        const created = await runChequeReminders(company.id, today, db);
        if (created > 0)
          logger.info('Cheque reminders written', { companyId: company.id, created });
      } catch (error) {
        logger.error('Cheque reminders failed', { companyId: company.id, error });
      }
    }
  },
);
