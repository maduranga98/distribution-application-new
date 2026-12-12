import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { adminDb } from '../admin';
import { requirePlatformAdmin } from '../auth/caller';
import { parseInput } from '../auth/schemas';
import { callable, logTrigger } from '../observe/log';
import { removeDemoCompanies, seedDemoCompany, type DemoResult } from './seed';

const resetSchema = z.object({}).strict();

const LOCK_PATH = 'platform/demoReset';
/** A reset takes under two minutes; a longer lease means a crashed run, which a new one may replace. */
const LEASE_MS = 9 * 60_000;

async function takeLease(db: Firestore, uid: string, now = Date.now()): Promise<void> {
  const ref = db.doc(LOCK_PATH);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const until: unknown = snap.get('until');
    if (until instanceof Timestamp && until.toMillis() > now) {
      throw new HttpsError(
        'failed-precondition',
        'A demo reset is already running. Try again in a few minutes.',
        {
          code: 'reset_running',
        },
      );
    }
    tx.set(ref, { until: Timestamp.fromMillis(now + LEASE_MS), by: uid });
  });
}

async function releaseLease(db: Firestore): Promise<void> {
  await db.doc(LOCK_PATH).set({ until: Timestamp.fromMillis(0) });
}

/** The reset, separate from the callable so it can be tested and run from a script. */
export async function runResetDemo(
  adminUid: string,
  db: Firestore = adminDb(),
): Promise<DemoResult> {
  await takeLease(db, adminUid);
  try {
    const removed = await removeDemoCompanies(db);
    const result = await seedDemoCompany({ adminUid, db });
    logTrigger('resetDemoCompany', { companyId: result.companyId }, 'ok', { removed });
    return result;
  } finally {
    await releaseLease(db).catch(() => undefined);
  }
}

/**
 * Platform admins only. Deletes every company flagged isDemo (and its Auth
 * users) and seeds a fresh one. A real company is never touched: only the
 * isDemo flag selects what is deleted, and no client can set that flag.
 */
export const resetDemoCompany = onCall<unknown, Promise<DemoResult>>(
  { timeoutSeconds: 540, memory: '1GiB' },
  callable('resetDemoCompany', async (request) => {
    const adminUid = requirePlatformAdmin(request);
    parseInput(resetSchema, request.data ?? {});
    return runResetDemo(adminUid);
  }),
);
