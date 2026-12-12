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
import { financeRefs, partyKey, type PartyType } from './model';
import { expectedBalance } from './recalc';

/**
 * The nightly balance check. It compares every customer's and distributor's
 * stored balance with what their processed documents add up to, and reports
 * the parties that differ in one notification for the company. It never
 * changes a balance: the owner decides, and recalcPartyBalance repairs it.
 */

const PAGE_SIZE = 500;

/** Most suspects confirmed from source documents in one run (each costs several reads). */
const MAX_VERIFIED = 200;

/** Most parties named in the notification. */
const MAX_REPORTED = 20;

export type DriftEntry = {
  partyType: PartyType;
  partyId: string;
  stored: number;
  expected: number;
};

export type DriftReport = {
  /** Parties whose quick check differs. */
  suspects: number;
  /** Parties confirmed from their source documents. */
  drifted: DriftEntry[];
  notified: boolean;
};

async function forEachDoc(
  query: Query,
  visit: (doc: QueryDocumentSnapshot) => void,
): Promise<void> {
  let last: QueryDocumentSnapshot | undefined;
  for (;;) {
    const ordered = query.orderBy(FieldPath.documentId()).limit(PAGE_SIZE);
    const snapshot = await (last ? ordered.startAfter(last) : ordered).get();
    for (const doc of snapshot.docs) visit(doc);
    if (snapshot.size < PAGE_SIZE) return;
    last = snapshot.docs[snapshot.docs.length - 1];
  }
}

/**
 * What every party's balance should be, from the markers and the bills, in
 * three passes over the company (not one query per party). A cheap first
 * look: suspects are confirmed from source documents afterwards.
 */
async function quickExpected(companyId: string, db: Firestore): Promise<Map<string, number>> {
  const { company } = financeRefs(companyId, db);
  const sums = new Map<string, number>();
  const add = (key: string, amount: number): void => {
    sums.set(key, (sums.get(key) ?? 0) + amount);
  };

  await forEachDoc(
    company
      .collection('financeProcessed')
      .where('status', '==', 'applied')
      .select('partyKey', 'subtype', 'effect', 'reversalEffect'),
    (doc) => {
      // A bill's effect is not in the markers: the bills themselves are counted below.
      if (doc.get('subtype') === 'bill') return;
      const key = textOf(doc.get('partyKey'));
      if (key !== '') add(key, intOr(doc.get('effect'), 0) + intOr(doc.get('reversalEffect'), 0));
    },
  );

  await forEachDoc(
    company
      .collection('invoices')
      .where('type', '==', 'distributor_sale')
      .select('distributorId', 'totals', 'status'),
    (doc) => {
      if (doc.get('status') === 'cancelled') return;
      const total: unknown = doc.get('totals.total');
      const distributorId = textOf(doc.get('distributorId'));
      if (distributorId !== '' && typeof total === 'number' && Number.isSafeInteger(total)) {
        add(partyKey('distributor', distributorId), total);
      }
    },
  );
  return sums;
}

async function storedBalances(
  companyId: string,
  type: PartyType,
  db: Firestore,
): Promise<Map<string, number>> {
  const { company } = financeRefs(companyId, db);
  const name = type === 'customer' ? 'customers' : 'distributors';
  const balances = new Map<string, number>();
  await forEachDoc(company.collection(name).select('balance'), (doc) => {
    balances.set(doc.id, intOr(doc.get('balance'), 0));
  });
  return balances;
}

/** Checks one company and writes a notification when balances have drifted. */
export async function checkCompanyDrift(
  companyId: string,
  db: Firestore = adminDb(),
  today: string = colomboToday(),
): Promise<DriftReport> {
  const refs = financeRefs(companyId, db);
  const expected = await quickExpected(companyId, db);

  const suspects: { type: PartyType; id: string }[] = [];
  for (const type of ['customer', 'distributor'] as const) {
    const stored = await storedBalances(companyId, type, db);
    for (const [id, balance] of stored) {
      if ((expected.get(partyKey(type, id)) ?? 0) !== balance) suspects.push({ type, id });
    }
  }

  const drifted: DriftEntry[] = [];
  for (const { type, id } of suspects.slice(0, MAX_VERIFIED)) {
    // Confirm from the source documents, in a transaction so a function
    // writing at the same moment cannot make a healthy party look drifted.
    const entry = await db.runTransaction(async (tx) => {
      const party = await tx.get(refs.party(type, id));
      const fold = await expectedBalance(refs, type, id, (query) => tx.get(query));
      const stored = intOr(party.get('balance'), 0);
      return stored === fold.balance
        ? null
        : { partyType: type, partyId: id, stored, expected: fold.balance };
    });
    if (entry) drifted.push(entry);
  }

  if (drifted.length === 0) return { suspects: suspects.length, drifted, notified: false };

  await refs.company
    .collection('notifications')
    .doc(`drift_${today}`)
    .set({
      kind: 'finance',
      type: 'balance_drift',
      audience: 'company',
      distributorId: '',
      count: drifted.length,
      unverified: Math.max(0, suspects.length - MAX_VERIFIED),
      parties: drifted.slice(0, MAX_REPORTED),
      createdAt: FieldValue.serverTimestamp(),
    });
  return { suspects: suspects.length, drifted, notified: true };
}

/**
 * Every night at 02:30 Colombo time: checks each company's balances and
 * reports drift to the company's notifications. One company failing does not
 * stop the others.
 */
export const nightlyBalanceCheck = onSchedule(
  {
    schedule: '30 2 * * *',
    timeZone: 'Asia/Colombo',
    timeoutSeconds: 540,
    memory: '1GiB',
  },
  async () => {
    const db = adminDb();
    const companies = await db.collection('companies').select().get();
    for (const company of companies.docs) {
      try {
        const report = await checkCompanyDrift(company.id, db);
        if (report.drifted.length > 0) {
          logger.warn('Balance drift found', {
            companyId: company.id,
            drifted: report.drifted.length,
          });
        }
      } catch (error) {
        logger.error('Balance check failed', { companyId: company.id, error });
      }
    }
  },
);
