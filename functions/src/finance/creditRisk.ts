import {
  FieldPath,
  FieldValue,
  type Firestore,
  type Query,
  type QueryDocumentSnapshot,
} from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { adminDb } from '../admin';
import { intOr, textOf } from '../billing/plan';
import { colomboToday } from '../orders/billing';
import {
  planCreditRisk,
  type OpenPromise,
  type RiskCustomer,
  type RiskInvoice,
  type RiskPlan,
} from './creditRiskPlan';
import { isSafeId } from './model';

/**
 * checkCreditRisk, every day at 06:30 Colombo time. For each company it finds
 * shops over their credit limit or with an invoice past its credit days plus
 * the company's creditGraceDays, and tells the distributor in one notification
 * per day. It never puts a shop on hold: the distributor decides. A promise
 * to pay whose date has passed with the balance not reduced becomes 'broken'.
 */

const PAGE_SIZE = 500;
const ALREADY_EXISTS = 6;
const MAX_GRACE_DAYS = 365;

export type CreditRiskReport = { notified: number; broken: number };

/**
 * Reads every document of a query in pages. A query with a range filter must
 * be ordered by the filtered field first, so pass it as `rangeField`.
 */
async function readAll(
  query: Query,
  visit: (doc: QueryDocumentSnapshot) => void,
  rangeField?: string,
): Promise<void> {
  let last: QueryDocumentSnapshot | undefined;
  for (;;) {
    const base = rangeField ? query.orderBy(rangeField) : query;
    const ordered = base.orderBy(FieldPath.documentId()).limit(PAGE_SIZE);
    const snapshot = await (last ? ordered.startAfter(last) : ordered).get();
    for (const doc of snapshot.docs) visit(doc);
    if (snapshot.size < PAGE_SIZE) return;
    last = snapshot.docs[snapshot.docs.length - 1];
  }
}

function isAlreadyExists(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === ALREADY_EXISTS
  );
}

/** The company's grace days: a whole number from 0 to 365, 0 when unset or invalid. */
export function readGraceDays(settings: unknown): number {
  const source =
    typeof settings === 'object' && settings !== null ? (settings as Record<string, unknown>) : {};
  const days = intOr(source.creditGraceDays, 0);
  return days >= 0 && days <= MAX_GRACE_DAYS ? days : 0;
}

async function loadInputs(
  companyId: string,
  db: Firestore,
): Promise<{
  graceDays: number;
  customers: RiskCustomer[];
  invoices: RiskInvoice[];
  promises: OpenPromise[];
}> {
  const company = db.doc(`companies/${companyId}`);
  const companyDoc = await company.get();
  const customers: RiskCustomer[] = [];
  const creditDays = new Map<string, number>();
  await readAll(
    company.collection('customers').where('balance', '>', 0),
    (doc) => {
      const distributorId = textOf(doc.get('distributorId'));
      if (!isSafeId(distributorId)) return;
      const days = Math.max(0, intOr(doc.get('creditDays'), 0));
      creditDays.set(doc.id, days);
      customers.push({
        id: doc.id,
        name: textOf(doc.get('name')),
        distributorId,
        balance: intOr(doc.get('balance'), 0),
        creditLimit: Math.max(0, intOr(doc.get('creditLimit'), 0)),
        creditDays: days,
        creditHold: doc.get('creditHold') === true,
        active: doc.get('active') !== false,
      });
    },
    'balance',
  );

  const invoices: RiskInvoice[] = [];
  await readAll(
    company.collection('invoices').where('type', '==', 'sale').where('balanceDue', '>', 0),
    (doc) => {
      const customerId = textOf(doc.get('customerId'));
      if (!creditDays.has(customerId)) return;
      const issued = textOf(doc.get('issueDate')) || textOf(doc.get('date'));
      const risk: RiskInvoice = {
        customerId,
        date: /^\d{4}-\d{2}-\d{2}$/.test(issued) ? issued : colomboDay(doc.get('createdAt')),
        dueDate: /^\d{4}-\d{2}-\d{2}$/.test(textOf(doc.get('dueDate')))
          ? textOf(doc.get('dueDate'))
          : '',
        due: intOr(doc.get('balanceDue'), 0),
      };
      if (risk.date !== '' || risk.dueDate !== '') invoices.push(risk);
    },
    'balanceDue',
  );

  const promises: OpenPromise[] = [];
  await readAll(
    company.collection('followUps').where('status', '==', 'open').where('type', '==', 'promise'),
    (doc) => {
      const balanceAtPromise: unknown = doc.get('balanceAtPromise');
      if (typeof balanceAtPromise !== 'number' || !Number.isSafeInteger(balanceAtPromise)) return;
      promises.push({
        id: doc.id,
        customerId: textOf(doc.get('customerId')),
        distributorId: textOf(doc.get('distributorId')),
        promisedDate: textOf(doc.get('promisedDate')),
        balanceAtPromise,
      });
    },
  );
  return { graceDays: readGraceDays(companyDoc.get('settings')), customers, invoices, promises };
}

function colomboDay(value: unknown): string {
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    const toDate = (value as { toDate: () => Date }).toDate;
    return colomboToday(toDate.call(value));
  }
  return '';
}

/** Writes a plan: one notification per distributor and day, and the broken promises. */
export async function writeRiskPlan(
  companyId: string,
  plan: RiskPlan,
  db: Firestore,
): Promise<CreditRiskReport> {
  const company = db.doc(`companies/${companyId}`);
  let notified = 0;
  for (const note of plan.notifications) {
    try {
      await company.collection('notifications').doc(note.id).create({
        kind: 'credit',
        type: 'credit_risk',
        audience: 'distributor',
        distributorId: note.distributorId,
        count: note.count,
        overLimit: note.overLimit,
        overdue: note.overdue,
        customers: note.customers,
        createdAt: FieldValue.serverTimestamp(),
      });
      notified += 1;
    } catch (error) {
      if (!isAlreadyExists(error)) throw error;
    }
  }

  let broken = 0;
  for (const id of plan.brokenPromiseIds) {
    const ref = company.collection('followUps').doc(id);
    const changed = await db.runTransaction(async (tx) => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists || snapshot.get('status') !== 'open') return false;
      tx.update(ref, {
        status: 'broken',
        brokenAt: FieldValue.serverTimestamp(),
        updatedBy: 'system',
        updatedAt: FieldValue.serverTimestamp(),
      });
      return true;
    });
    if (changed) broken += 1;
  }
  return { notified, broken };
}

/** Runs the check for one company as of `today` (YYYY-MM-DD, Colombo). */
export async function runCreditRisk(
  companyId: string,
  today: string,
  db: Firestore = adminDb(),
): Promise<CreditRiskReport> {
  const input = await loadInputs(companyId, db);
  const plan = planCreditRisk({ today, ...input });
  return writeRiskPlan(companyId, plan, db);
}

export const checkCreditRisk = onSchedule(
  {
    schedule: '30 6 * * *',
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
        const report = await runCreditRisk(company.id, today, db);
        if (report.notified > 0 || report.broken > 0) {
          logger.info('Credit risk checked', { companyId: company.id, ...report });
        }
      } catch (error) {
        logger.error('Credit risk check failed', { companyId: company.id, error });
      }
    }
  },
);
