import { FieldValue, type Firestore, type Transaction } from 'firebase-admin/firestore';
import { adminDb } from '../admin';
import { isSafeId } from '../finance/model';
import {
  attendanceMarkerId,
  isEmptyDelta,
  negateDelta,
  planAttendanceStats,
  marketReturnMarkerId,
  planInvoiceStats,
  planShopVisitStats,
  shopVisitMarkerId,
  planMarketReturnStats,
  planMovementStats,
  planPaymentStats,
  planSmsStats,
  readDelta,
  scopesOf,
  smsMarkerId,
  smsMilestonesFor,
  statsDocId,
  toWrite,
  totalsDocId,
  type BalanceChange,
  type PlanResult,
  type StatDelta,
  type StatsPlan,
} from './model';

/**
 * The transactional appliers behind the stats triggers.
 *
 * Every event is counted once. A processed marker, companies/{id}/statsProcessed/{key},
 * is created in the same transaction as the increments, so a retried or
 * duplicated trigger finds the marker and changes nothing. The transaction
 * reads only markers and writes counters with increment(), so a busy day
 * document never makes a transaction retry.
 */

export type StatsStatus = 'applied' | 'duplicate' | 'ignored' | 'reversed' | 'missing';
export type StatsResult = { status: StatsStatus; reason: string };

const done = (status: StatsStatus, reason = ''): StatsResult => ({ status, reason });

function markerRef(db: Firestore, companyId: string, key: string) {
  return db.doc(`companies/${companyId}/statsProcessed/${key}`);
}

function assertCompany(companyId: string): void {
  if (!isSafeId(companyId)) throw new Error('companyId is invalid');
}

/** Adds `delta` to every stats document of the plan's scopes (reads nothing). */
function writeDelta(
  tx: Transaction,
  db: Firestore,
  companyId: string,
  plan: StatsPlan,
  delta: StatDelta,
): number {
  if (isEmptyDelta(delta)) return 0;
  const scopes = scopesOf(plan.distributorId, plan.repId);
  for (const scope of scopes) {
    const ref = db.doc(`companies/${companyId}/dailyStats/${statsDocId(plan.date, scope.key)}`);
    const write = toWrite(scope, plan.date, plan.distributorId, delta, (amount) =>
      FieldValue.increment(amount),
    );
    tx.set(ref, { ...write, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  }
  return scopes.length;
}

type CountOptions = {
  /** Keep the delta on the marker so the event can be taken back out later. */
  keepDelta: boolean;
  kind: string;
  /**
   * Leave a marker even when the event is not counted, so a later reversal of
   * it finds something and is a harmless no-op instead of waiting for a count
   * that will never come.
   */
  markIgnored?: boolean;
};

/** Counts one event once, under the marker `key`. */
async function countOnce(
  db: Firestore,
  companyId: string,
  key: string,
  result: PlanResult,
  options: CountOptions,
): Promise<StatsResult> {
  const marker = markerRef(db, companyId, key);
  if (!result.ok) {
    if (options.markIgnored !== true) return done('ignored', result.reason);
    return db.runTransaction(async (tx): Promise<StatsResult> => {
      if ((await tx.get(marker)).exists) return done('duplicate');
      tx.create(marker, {
        kind: options.kind,
        status: 'ignored',
        reason: result.reason,
        reversed: false,
        at: FieldValue.serverTimestamp(),
      });
      return done('ignored', result.reason);
    });
  }
  const plan = result.plan;
  return db.runTransaction(async (tx): Promise<StatsResult> => {
    if ((await tx.get(marker)).exists) return done('duplicate');
    const scopes = writeDelta(tx, db, companyId, plan, plan.delta);
    tx.create(marker, {
      kind: options.kind,
      status: scopes === 0 ? 'empty' : 'applied',
      date: plan.date,
      distributorId: plan.distributorId,
      repId: plan.repId,
      reversed: false,
      ...(options.keepDelta ? { delta: plan.delta } : {}),
      at: FieldValue.serverTimestamp(),
    });
    return done('applied');
  });
}

/** Takes a counted event back out, once, using the delta kept on its marker. */
async function reverseOnce(
  db: Firestore,
  companyId: string,
  key: string,
): Promise<StatsResult> {
  const marker = markerRef(db, companyId, key);
  return db.runTransaction(async (tx): Promise<StatsResult> => {
    const snap = await tx.get(marker);
    if (!snap.exists) return done('missing');
    if (snap.get('reversed') === true) return done('duplicate');
    const plan: StatsPlan = {
      date: String(snap.get('date') ?? ''),
      distributorId: String(snap.get('distributorId') ?? ''),
      repId: String(snap.get('repId') ?? ''),
      delta: negateDelta(readDelta(snap.get('delta'))),
    };
    // A marker left for an event that was not counted has nothing to take back.
    if (!isEmptyDelta(plan.delta)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(plan.date)) return done('ignored', 'no_date');
      writeDelta(tx, db, companyId, plan, plan.delta);
    }
    tx.update(marker, { reversed: true, reversedAt: FieldValue.serverTimestamp() });
    return done('reversed');
  });
}

// ------------------------------------------------------------------ appliers

/** A new rep sale, rep return or company bill. */
export async function applyInvoiceStats(
  companyId: string,
  invoiceId: string,
  data: Record<string, unknown> | undefined,
  db: Firestore = adminDb(),
): Promise<StatsResult> {
  assertCompany(companyId);
  if (!isSafeId(invoiceId)) throw new Error('invoiceId is invalid');
  const plan = planInvoiceStats(data);
  const isBill = data?.type === 'distributor_sale';
  const counted = await countOnce(db, companyId, `inv_${invoiceId}`, plan, {
    keepDelta: isBill,
    kind: 'invoice',
    markIgnored: isBill,
  });
  // A rep's shop visit is counted once per rep, shop and day, whatever the invoice count.
  const visit = planShopVisitStats(data);
  if (visit.ok) {
    await countOnce(
      db,
      companyId,
      shopVisitMarkerId(
        visit.plan.date,
        visit.plan.repId,
        String(data?.customerId ?? ''),
      ),
      visit,
      { keepDelta: false, kind: 'shopVisit' },
    );
  }
  return counted;
}

/** A company bill that was cancelled leaves the billed totals. */
export async function reverseInvoiceStats(
  companyId: string,
  invoiceId: string,
  db: Firestore = adminDb(),
): Promise<StatsResult> {
  assertCompany(companyId);
  if (!isSafeId(invoiceId)) throw new Error('invoiceId is invalid');
  return reverseOnce(db, companyId, `inv_${invoiceId}`);
}

/** A new payment. */
export async function applyPaymentStats(
  companyId: string,
  paymentId: string,
  data: Record<string, unknown> | undefined,
  db: Firestore = adminDb(),
): Promise<StatsResult> {
  assertCompany(companyId);
  if (!isSafeId(paymentId)) throw new Error('paymentId is invalid');
  return countOnce(db, companyId, `pay_${paymentId}`, planPaymentStats(data), {
    keepDelta: true,
    kind: 'payment',
    markIgnored: true,
  });
}

/** A payment that became bounced or cancelled leaves the collections. */
export async function reversePaymentStats(
  companyId: string,
  paymentId: string,
  db: Firestore = adminDb(),
): Promise<StatsResult> {
  assertCompany(companyId);
  if (!isSafeId(paymentId)) throw new Error('paymentId is invalid');
  return reverseOnce(db, companyId, `pay_${paymentId}`);
}

/** A rep check-in. A rep counts once per day, however many check-ins there are. */
export async function applyAttendanceStats(
  companyId: string,
  data: Record<string, unknown> | undefined,
  db: Firestore = adminDb(),
): Promise<StatsResult> {
  assertCompany(companyId);
  const plan = planAttendanceStats(data);
  if (!plan.ok) return done('ignored', plan.reason);
  return countOnce(
    db,
    companyId,
    attendanceMarkerId(plan.plan.date, plan.plan.repId),
    plan,
    { keepDelta: false, kind: 'attendance' },
  );
}

/** A market return collected from a shop, counted once (at price) on the day it was collected. */
export async function applyMarketReturnStats(
  companyId: string,
  returnNo: string,
  data: Record<string, unknown> | undefined,
  db: Firestore = adminDb(),
): Promise<StatsResult> {
  assertCompany(companyId);
  if (!isSafeId(returnNo)) throw new Error('returnNo is invalid');
  return countOnce(db, companyId, marketReturnMarkerId(returnNo), planMarketReturnStats(data), {
    keepDelta: false,
    kind: 'marketReturn',
  });
}

/** A new stock movement, counted by type. */
export async function applyMovementStats(
  companyId: string,
  movementId: string,
  data: Record<string, unknown> | undefined,
  db: Firestore = adminDb(),
): Promise<StatsResult> {
  assertCompany(companyId);
  if (!isSafeId(movementId)) throw new Error('movementId is invalid');
  return countOnce(db, companyId, `mov_${movementId}`, planMovementStats(data), {
    keepDelta: false,
    kind: 'movement',
  });
}

/**
 * An SMS log entry as it is now. Each milestone it has reached (created, sent,
 * delivered, failed) is counted once, so the status moving on adds only what is new.
 */
export async function applySmsStats(
  companyId: string,
  smsId: string,
  data: Record<string, unknown> | undefined,
  db: Firestore = adminDb(),
): Promise<StatsResult> {
  assertCompany(companyId);
  if (!isSafeId(smsId)) throw new Error('smsId is invalid');
  const reached = smsMilestonesFor(data?.status);
  if (reached.length === 0) return done('ignored', 'unknown_status');
  const refs = reached.map((milestone) => markerRef(db, companyId, smsMarkerId(smsId, milestone)));

  return db.runTransaction(async (tx): Promise<StatsResult> => {
    const snaps = await tx.getAll(...refs);
    const fresh = reached.filter((_, index) => !snaps[index]?.exists);
    if (fresh.length === 0) return done('duplicate');
    const result = planSmsStats(data, fresh);
    if (!result.ok) return done('ignored', result.reason);
    writeDelta(tx, db, companyId, result.plan, result.plan.delta);
    for (const milestone of fresh) {
      tx.create(markerRef(db, companyId, smsMarkerId(smsId, milestone)), {
        kind: 'sms',
        milestone,
        date: result.plan.date,
        at: FieldValue.serverTimestamp(),
      });
    }
    return done('applied');
  });
}

// ------------------------------------------------------------ running totals

/**
 * Adds balance changes to statsTotals: one document for the company and one per
 * distributor. `eventKey` is the trigger event id, so a redelivered event is
 * counted once. statsTotals/{id} holds shopReceivable (what shops owe) and
 * distributorReceivable (what distributors owe the company), in cents.
 */
export async function applyBalanceChanges(
  companyId: string,
  eventKey: string,
  changes: readonly BalanceChange[],
  db: Firestore = adminDb(),
): Promise<StatsResult> {
  assertCompany(companyId);
  if (changes.length === 0) return done('ignored', 'no_change');
  const marker = markerRef(db, companyId, `ev_${eventKey.replace(/[^A-Za-z0-9_-]/g, '_')}`);
  const perDistributor = new Map<string, { shop: number; distributor: number }>();
  let shop = 0;
  let distributor = 0;
  for (const change of changes) {
    shop += change.shop;
    distributor += change.distributor;
    if (change.distributorId === '') continue;
    const current = perDistributor.get(change.distributorId) ?? { shop: 0, distributor: 0 };
    perDistributor.set(change.distributorId, {
      shop: current.shop + change.shop,
      distributor: current.distributor + change.distributor,
    });
  }

  return db.runTransaction(async (tx): Promise<StatsResult> => {
    if ((await tx.get(marker)).exists) return done('duplicate');
    const write = (id: string, distributorId: string, amounts: { shop: number; distributor: number }) => {
      tx.set(
        db.doc(`companies/${companyId}/statsTotals/${id}`),
        {
          scope: id,
          distributorId,
          ...(amounts.shop !== 0 ? { shopReceivable: FieldValue.increment(amounts.shop) } : {}),
          ...(amounts.distributor !== 0
            ? { distributorReceivable: FieldValue.increment(amounts.distributor) }
            : {}),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
    };
    write(totalsDocId(''), '', { shop, distributor });
    for (const [distributorId, amounts] of perDistributor) {
      write(totalsDocId(distributorId), distributorId, amounts);
    }
    tx.create(marker, { kind: 'balance', at: FieldValue.serverTimestamp() });
    return done('applied');
  });
}
