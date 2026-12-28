import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { adminDb } from '../admin';
import { FIXED_NUMBERING, counterRef, formatDocumentNumber, nextCounterValue } from '../auth/counter';
import type { Caller } from '../auth/policy';
import { SELF_DISTRIBUTOR_ID, type CompanyMode } from '../auth/roles';
import { parseInput } from '../auth/schemas';
import { loadBalances, simulate, stageMovements } from '../grn/ledger';
import { mayActFor, requireStockOperator } from '../stock/access';
import { colomboDate, isDateString } from '../closing/dates';
import { refreshRepClaims } from '../team/vehicles';
import { planAssignment } from './assign';
import { warehouseQuantities } from './ledger';
import { isLoadingStatus, readLines, totalValue, type LoadingLine, type LoadingStatus } from './model';
import { notifyLoadingCancelled } from './notify';
import { planLoad, planUnload, shortLines, type LineAvailability } from './plan';
import { cancelLoadingSchema, postLoadingSchema } from './schemas';

/**
 * The loading workflow. Each function checks who is calling, then does its
 * whole job in one Firestore transaction: the status change, the movements and
 * the balances either all happen or none does. Each is safe to repeat: a
 * second call on a loading that is already in the target status changes nothing.
 *
 * Status moves only here:
 *   draft  -> posted      postLoading
 *   posted -> cancelled   cancelLoading
 * A client writes and edits drafts, nothing more (firestore.rules).
 */

export type LoadingActionResult = {
  loadingId: string;
  /** '' until the loading is posted. */
  loadingNo: string;
  status: LoadingStatus;
  /** True when the loading was already in this status and nothing was changed. */
  alreadyDone: boolean;
  /** The lines the warehouse could not serve; set only when nothing was posted. */
  short: LineAvailability[];
};

const ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

type StoredLoading = {
  status: LoadingStatus | null;
  loadingNo: string;
  distributorId: string;
  vehicleId: string;
  repId: string;
  date: string;
  rawLines: unknown;
  postedAt: Timestamp | null;
};

function readStored(snap: FirebaseFirestore.DocumentSnapshot): StoredLoading {
  const status: unknown = snap.get('status');
  const postedAt: unknown = snap.get('postedAt');
  return {
    status: isLoadingStatus(status) ? status : null,
    loadingNo: text(snap.get('loadingNo')),
    distributorId: text(snap.get('distributorId')),
    vehicleId: text(snap.get('vehicleId')),
    repId: text(snap.get('repId')),
    date: text(snap.get('date')),
    rawLines: snap.get('lines'),
    postedAt: postedAt instanceof Timestamp ? postedAt : null,
  };
}

function linesOrThrow(raw: unknown): LoadingLine[] {
  const lines = readLines(raw);
  if (!lines) {
    throw new HttpsError(
      'invalid-argument',
      'The loading needs 1 to 100 product lines, each with a whole quantity and no product twice.',
    );
  }
  return lines;
}

function result(
  loadingId: string,
  loadingNo: string,
  status: LoadingStatus,
  alreadyDone: boolean,
  short: LineAvailability[] = [],
): LoadingActionResult {
  return { loadingId, loadingNo, status, alreadyDone, short };
}

function wrongStatus(status: LoadingStatus | null, action: string): HttpsError {
  return new HttpsError(
    'failed-precondition',
    `A loading that is ${status ?? 'in an unknown state'} cannot be ${action}.`,
    { code: 'wrong_status', status },
  );
}

function notYours(): HttpsError {
  return new HttpsError('permission-denied', 'You cannot act on this loading.');
}

// --------------------------------------------------------------- postLoading

/**
 * Posts a draft: numbers it (LD-000123 from the 'loading' counter), moves every
 * line from the distributor's warehouse to the vehicle (a 'load' movement per
 * line, refType 'loading') and sets it to 'posted'.
 *
 * The warehouse balance of every line is read again inside the transaction and
 * checked with the rule the stock trigger applies. When any line cannot be
 * served nothing is written and the short lines are returned: the trigger would
 * otherwise refuse the movement and mark it processed for good. The movements
 * are posted with their balances in the same transaction (as the GRN does), so
 * the vehicle holds the goods the moment the loading is posted.
 *
 * The rep named on the loading takes the vehicle in the same transaction (see
 * planAssignment); their claims are refreshed once it has committed.
 */
export async function runPostLoading(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<LoadingActionResult> {
  const { loadingId } = parseInput(postLoadingSchema, data);
  requireStockOperator(caller);
  const companyId = caller.companyId;
  const companyRef = db.doc(`companies/${companyId}`);
  const loadingRef = companyRef.collection('loadings').doc(loadingId);

  const claims = new Set<string>();
  const outcome = await db.runTransaction(async (tx) => {
    claims.clear();
    const [loadingSnap, companySnap] = await Promise.all([tx.get(loadingRef), tx.get(companyRef)]);
    if (!loadingSnap.exists) throw new HttpsError('not-found', 'Loading not found.');
    const stored = readStored(loadingSnap);
    if (!mayActFor(caller, stored.distributorId)) throw notYours();

    if (stored.status === 'posted') {
      // A retry after a lost reply: make sure the rep's claims caught up too.
      if (stored.repId !== '') claims.add(stored.repId);
      return result(loadingId, stored.loadingNo, 'posted', true);
    }
    if (stored.status !== 'draft') throw wrongStatus(stored.status, 'posted');

    const lines = linesOrThrow(stored.rawLines);
    if (!ID_PATTERN.test(stored.vehicleId)) {
      throw new HttpsError('invalid-argument', 'Choose the vehicle.');
    }
    if (!ID_PATTERN.test(stored.distributorId)) {
      throw new HttpsError('invalid-argument', 'The loading has no distributor.');
    }
    const mode: CompanyMode = companySnap.get('settings.mode') === 'direct' ? 'direct' : 'principal';
    if (mode === 'direct' && stored.distributorId !== SELF_DISTRIBUTOR_ID) {
      throw new HttpsError('invalid-argument', 'In direct mode a loading is for the company itself.');
    }
    if (mode === 'principal' && stored.distributorId === SELF_DISTRIBUTOR_ID) {
      throw new HttpsError('invalid-argument', 'Choose a distributor.');
    }

    const counter = counterRef(companyId, 'loading', db);
    const [vehicleSnap, distributorSnap, counterSnap] = await Promise.all([
      tx.get(companyRef.collection('vehicles').doc(stored.vehicleId)),
      mode === 'principal'
        ? tx.get(companyRef.collection('distributors').doc(stored.distributorId))
        : Promise.resolve(null),
      tx.get(counter),
    ]);
    if (!vehicleSnap.exists || vehicleSnap.get('active') === false) {
      throw new HttpsError('failed-precondition', 'The vehicle is missing or inactive.', {
        code: 'vehicle_unavailable',
      });
    }
    if (vehicleSnap.get('distributorId') !== stored.distributorId) {
      throw new HttpsError('failed-precondition', 'The vehicle does not belong to this distributor.', {
        code: 'vehicle_not_owned',
      });
    }
    if (distributorSnap && (!distributorSnap.exists || distributorSnap.get('active') === false)) {
      throw new HttpsError('failed-precondition', 'The distributor is missing or inactive.');
    }

    const counterValue = nextCounterValue(counterSnap);
    const loadingNo = formatDocumentNumber(FIXED_NUMBERING.loading, counterValue);
    const movements = planLoad(
      { id: loadingId, loadingNo, distributorId: stored.distributorId, vehicleId: stored.vehicleId, lines },
      caller.uid,
    );

    // All reads end here: the balances of every warehouse and vehicle line, read again now.
    const balances = await loadBalances(tx, companyRef, movements);
    const allowNegative = companySnap.get('settings.allowNegativeStock') === true;
    const short = shortLines(
      lines,
      warehouseQuantities(balances, stored.distributorId, lines),
      allowNegative,
    );
    if (short.length > 0) return result(loadingId, '', 'draft', false, short);

    const { failure, next } = simulate(movements, balances, allowNegative);
    if (failure) {
      // shortLines uses the same rule, so this is a guard against the two drifting apart.
      throw new HttpsError('failed-precondition', 'The warehouse does not have enough stock.', {
        code: 'insufficient_stock',
      });
    }

    const assignment = await planAssignment(tx, db, {
      companyId,
      distributorId: stored.distributorId,
      vehicleId: stored.vehicleId,
      repId: stored.repId,
      date: isDateString(stored.date) ? stored.date : colomboDate(),
      actorUid: caller.uid,
      vehicle: vehicleSnap,
    });
    for (const repId of assignment.reps) claims.add(repId);

    assignment.write();
    tx.set(counter, { value: counterValue }, { merge: true });
    stageMovements(tx, db, companyId, movements, next);
    tx.update(loadingRef, {
      status: 'posted',
      loadingNo,
      totalValue: totalValue(lines),
      postedBy: caller.uid,
      postedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return result(loadingId, loadingNo, 'posted', false);
  });

  for (const repId of claims) await refreshRepClaims(db, companyId, repId, caller.uid);
  return outcome;
}

// ------------------------------------------------------------- cancelLoading

/**
 * Cancels a posted loading while nothing has been sold from the vehicle since
 * it was posted (no 'sale' movement leaves the vehicle at or after postedAt).
 * The loaded quantities go back to the warehouse ('unload' movements) and the
 * status becomes 'cancelled' with the reason. When goods have been sold the
 * call fails with code 'sold_since_loading': the rest must be returned through
 * the unload flow. The distributor is notified once the cancellation commits.
 */
export async function runCancelLoading(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<LoadingActionResult> {
  const { loadingId, reason } = parseInput(cancelLoadingSchema, data);
  requireStockOperator(caller);
  const companyId = caller.companyId;
  const companyRef = db.doc(`companies/${companyId}`);
  const loadingRef = companyRef.collection('loadings').doc(loadingId);

  const outcome = await db.runTransaction(async (tx) => {
    const [loadingSnap, companySnap] = await Promise.all([tx.get(loadingRef), tx.get(companyRef)]);
    if (!loadingSnap.exists) throw new HttpsError('not-found', 'Loading not found.');
    const stored = readStored(loadingSnap);
    if (!mayActFor(caller, stored.distributorId)) throw notYours();

    if (stored.status === 'cancelled') {
      return { done: result(loadingId, stored.loadingNo, 'cancelled', true), notify: false, stored };
    }
    if (stored.status !== 'posted') throw wrongStatus(stored.status, 'cancelled');
    if (stored.postedAt === null) {
      throw new HttpsError('failed-precondition', 'The loading has no posting time.', {
        code: 'no_posted_at',
      });
    }

    const lines = linesOrThrow(stored.rawLines);
    const sold = await tx.get(
      companyRef
        .collection('stockMovements')
        .where('fromLocation', '==', stored.vehicleId)
        .where('type', '==', 'sale')
        .where('createdAt', '>=', stored.postedAt)
        .limit(1),
    );
    if (!sold.empty) {
      throw new HttpsError(
        'failed-precondition',
        'Goods have been sold from this vehicle since it was loaded, so the loading cannot be cancelled. Return what is left through the unload flow.',
        { code: 'sold_since_loading' },
      );
    }

    const movements = planUnload(
      {
        id: loadingId,
        loadingNo: stored.loadingNo,
        distributorId: stored.distributorId,
        vehicleId: stored.vehicleId,
        lines,
      },
      caller.uid,
      reason,
    );
    const balances = await loadBalances(tx, companyRef, movements);
    const allowNegative = companySnap.get('settings.allowNegativeStock') === true;
    const { failure, next } = simulate(movements, balances, allowNegative);
    if (failure) {
      // Something other than a sale (an adjustment, a damage) has taken the goods off the vehicle.
      throw new HttpsError(
        'failed-precondition',
        'The vehicle no longer holds the loaded goods. Return what is left through the unload flow.',
        { code: 'vehicle_stock_short', productId: failure.productId },
      );
    }

    stageMovements(tx, db, companyId, movements, next);
    tx.update(loadingRef, {
      status: 'cancelled',
      cancelReason: reason,
      cancelledAt: FieldValue.serverTimestamp(),
      cancelledBy: caller.uid,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { done: result(loadingId, stored.loadingNo, 'cancelled', false), notify: true, stored };
  });

  if (outcome.notify) {
    await notifyLoadingCancelled(db, companyId, {
      id: loadingId,
      loadingNo: outcome.stored.loadingNo,
      distributorId: outcome.stored.distributorId,
      vehicleId: outcome.stored.vehicleId,
      reason,
    });
  }
  return outcome.done;
}
