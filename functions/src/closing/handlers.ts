import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { adminDb } from '../admin';
import { parseInput } from '../auth/schemas';
import type { Caller } from '../auth/policy';
import { isStaffRole, mayActFor } from '../stock/access';
import { loadBalances, simulate, stageMovements } from '../grn/ledger';
import { handoverEntry, entryId, shortageRecoveryEntry } from '../cashbook/plan';
import { createEntry } from '../cashbook/write';
import { colomboDate } from './dates';
import {
  isClosingStatus,
  isShortageKind,
  isShortageStatus,
  readStockLines,
  readTotals,
  type ClosingStatus,
  type Resolution,
  type ShortageKind,
  type ShortageStatus,
  type Totals,
} from './model';
import {
  computeDifferences,
  needsStaffApproval,
  planClosing,
  planResolution,
  productIdsOf,
  valueAtCost,
} from './plan';
import {
  adjustClosingSchema,
  approveClosingSchema,
  rejectClosingSchema,
  resolveShortageSchema,
} from './schemas';

/**
 * The day-closing workflow. Each function checks who is calling, then does its
 * whole job in one Firestore transaction: the status, the stock movements, the
 * balances and the shortages either all happen or none does. Each is safe to
 * repeat: a second call on a closing already in the target status writes nothing.
 *
 * Status moves only here (a rep's submit and resubmit are in the rules):
 *   submitted | adjusted -> approved   approveClosing
 *   submitted | adjusted -> rejected   rejectClosing
 *   submitted | adjusted -> adjusted   adjustClosing   (the distributor corrects the counts)
 */

export type ClosingActionResult = {
  closingId: string;
  status: ClosingStatus;
  /** True when the closing was already in this status and nothing was written. */
  alreadyDone: boolean;
  /** Open shortages created by an approval (0 otherwise). */
  shortages: number;
  /** Product lines that came back over the expected quantity (0 otherwise). */
  surplusLines: number;
};

export type ShortageActionResult = {
  shortageId: string;
  status: ShortageStatus;
  alreadyDone: boolean;
  /** The write-off movement posted, or ''. */
  movementId: string;
  /** The cash book entry made when a shortage is recovered, or ''. */
  cashbookId: string;
};

type StoredClosing = {
  status: ClosingStatus | null;
  distributorId: string;
  vehicleId: string;
  repId: string;
  version: number;
  expectedVersion: number | null;
  expected: Totals | null;
  declared: Totals | null;
};

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function readClosing(snap: FirebaseFirestore.DocumentSnapshot): StoredClosing {
  const status: unknown = snap.get('status');
  const version: unknown = snap.get('version');
  const expectedVersion: unknown = snap.get('expectedVersion');
  return {
    status: isClosingStatus(status) ? status : null,
    distributorId: text(snap.get('distributorId')),
    vehicleId: text(snap.get('vehicleId')),
    repId: text(snap.get('repId')),
    version: typeof version === 'number' ? version : 1,
    expectedVersion: typeof expectedVersion === 'number' ? expectedVersion : null,
    expected: readTotals(snap.get('expected')),
    declared: readTotals(snap.get('declared')),
  };
}

function result(
  closingId: string,
  status: ClosingStatus,
  alreadyDone: boolean,
  shortages = 0,
  surplusLines = 0,
): ClosingActionResult {
  return { closingId, status, alreadyDone, shortages, surplusLines };
}

function wrongStatus(status: ClosingStatus | null, action: string): HttpsError {
  return new HttpsError(
    'failed-precondition',
    `A closing that is ${status ?? 'in an unknown state'} cannot be ${action}.`,
    { code: 'wrong_status', status },
  );
}

/** The closing's expected figures must have been written by the trigger for this version. */
function expectedOrThrow(stored: StoredClosing): Totals {
  if (stored.expected === null || stored.expectedVersion !== stored.version) {
    throw new HttpsError(
      'failed-precondition',
      'The expected figures are still being worked out. Try again in a moment.',
      { code: 'expected_pending' },
    );
  }
  return stored.expected;
}

function declaredOrThrow(stored: StoredClosing): Totals {
  if (stored.declared === null) {
    throw new HttpsError('failed-precondition', 'The counts on this closing are not valid.', {
      code: 'invalid_declared',
    });
  }
  return stored.declared;
}

function authorize(caller: Caller, distributorId: string): void {
  if (!mayActFor(caller, distributorId)) {
    throw new HttpsError('permission-denied', 'This closing is not for your distributor.');
  }
}

function vehicleChanged(): HttpsError {
  return new HttpsError(
    'failed-precondition',
    'The stock on the vehicle changed since this was counted. Check the vehicle and try again.',
    { code: 'vehicle_stock_changed' },
  );
}

async function unknownProducts(
  tx: FirebaseFirestore.Transaction,
  db: Firestore,
  companyId: string,
  productIds: readonly string[],
): Promise<FirebaseFirestore.DocumentSnapshot[]> {
  if (productIds.length === 0) return [];
  const snaps = await tx.getAll(
    ...productIds.map((id) => db.doc(`companies/${companyId}/products/${id}`)),
  );
  const missing = snaps.find((snap) => !snap.exists);
  if (missing) {
    throw new HttpsError('failed-precondition', 'A product on this closing no longer exists.', {
      code: 'unknown_product',
      productId: missing.id,
    });
  }
  return snaps;
}

// -------------------------------------------------------------- approveClosing

/**
 * The distributor of the closing, an owner or a manager approves it. What the
 * rep counted comes off the vehicle into the distributor's warehouse; goods
 * missing stay on the vehicle and open a shortage; goods over come in as a
 * flagged adjustment; cash and cheque differences are recorded as a handover,
 * with an open shortage when the rep handed in less.
 */
export async function runApproveClosing(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<ClosingActionResult> {
  const { closingId, note } = parseInput(approveClosingSchema, data);
  const companyId = caller.companyId;
  const companyRef = db.doc(`companies/${companyId}`);
  const closingRef = companyRef.collection('dayClosings').doc(closingId);

  return db.runTransaction(async (tx) => {
    const [snap, companySnap] = await Promise.all([tx.get(closingRef), tx.get(companyRef)]);
    if (!snap.exists) throw new HttpsError('not-found', 'Closing not found.');
    const stored = readClosing(snap);
    authorize(caller, stored.distributorId);

    if (stored.status === 'approved') return result(closingId, 'approved', true);
    if (stored.status !== 'submitted' && stored.status !== 'adjusted') {
      throw wrongStatus(stored.status, 'approved');
    }
    const expected = expectedOrThrow(stored);
    const declared = declaredOrThrow(stored);

    const plan = planClosing(
      {
        id: closingId,
        distributorId: stored.distributorId,
        vehicleId: stored.vehicleId,
        repId: stored.repId,
        expected,
        declared,
      },
      caller.uid,
    );

    const productIds = productIdsOf(expected.stock, declared.stock);
    const productSnaps = await unknownProducts(tx, db, companyId, productIds);
    const costs = new Map(
      productSnaps.map((product) => [product.id, product.get('cost') as unknown]),
    );

    const allowNegative = companySnap.get('settings.allowNegativeStock') === true;
    const balances = await loadBalances(tx, companyRef, plan.movements);
    const { failure, next } = simulate(plan.movements, balances, allowNegative);
    if (failure) throw vehicleChanged();

    stageMovements(tx, db, companyId, plan.movements, next);

    for (const shortage of plan.shortages) {
      tx.create(companyRef.collection('repShortages').doc(shortage.id), {
        closingId,
        repId: stored.repId,
        distributorId: stored.distributorId,
        vehicleId: stored.vehicleId,
        kind: shortage.kind,
        productId: shortage.productId,
        qty: shortage.qty,
        valueAtCost:
          shortage.kind === 'stock'
            ? valueAtCost(shortage.qty, costs.get(shortage.productId))
            : shortage.amount,
        status: 'open',
        note: '',
        createdBy: caller.uid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    if (plan.handover) {
      tx.create(companyRef.collection('cashHandovers').doc(plan.handover.id), {
        closingId,
        repId: stored.repId,
        distributorId: stored.distributorId,
        expectedCash: plan.handover.expectedCash,
        receivedCash: plan.handover.receivedCash,
        difference: plan.handover.difference,
        expectedCheques: plan.handover.expectedCheques,
        receivedCheques: plan.handover.receivedCheques,
        chequeDifference: plan.handover.chequeDifference,
        receivedBy: caller.uid,
        at: FieldValue.serverTimestamp(),
      });
      // The cash the distributor counted in enters its cash book, once, with the closing's day.
      const entry = handoverEntry({
        closingId,
        distributorId: stored.distributorId,
        receivedCash: plan.handover.receivedCash,
        date: text(snap.get('date')) || colomboDate(),
      });
      if (entry) createEntry(tx, companyRef, entry, caller.uid);
    }

    tx.update(closingRef, {
      status: 'approved',
      reviewedBy: caller.uid,
      reviewedAt: FieldValue.serverTimestamp(),
      reviewNote: note,
      hasSurplus: plan.surplus.length > 0,
      shortageCount: plan.shortages.length,
    });
    return result(closingId, 'approved', false, plan.shortages.length, plan.surplus.length);
  });
}

// --------------------------------------------------------------- rejectClosing

/** Sends a closing back to the rep with a note. Nothing moves; the rep may resubmit. */
export async function runRejectClosing(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<ClosingActionResult> {
  const { closingId, note } = parseInput(rejectClosingSchema, data);
  const closingRef = db.doc(`companies/${caller.companyId}/dayClosings/${closingId}`);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(closingRef);
    if (!snap.exists) throw new HttpsError('not-found', 'Closing not found.');
    const stored = readClosing(snap);
    authorize(caller, stored.distributorId);

    if (stored.status === 'rejected') return result(closingId, 'rejected', true);
    if (stored.status !== 'submitted' && stored.status !== 'adjusted') {
      throw wrongStatus(stored.status, 'rejected');
    }
    tx.update(closingRef, {
      status: 'rejected',
      reviewedBy: caller.uid,
      reviewedAt: FieldValue.serverTimestamp(),
      reviewNote: note,
    });
    return result(closingId, 'rejected', false);
  });
}

// --------------------------------------------------------------- adjustClosing

/**
 * The distributor corrects the counts before approving. The figures the rep
 * declared (or the previous correction) go into the `history` array next to the
 * new ones, with who, when and why, so both values survive. Differences are
 * recomputed against the same expected figures.
 */
export async function runAdjustClosing(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<ClosingActionResult> {
  const input = parseInput(adjustClosingSchema, data);
  if (caller.role !== 'distributor') {
    throw new HttpsError('permission-denied', 'Only the distributor can correct a closing.');
  }
  const stock = readStockLines(input.stock);
  if (stock === null) {
    throw new HttpsError('invalid-argument', 'List each product once, with a whole quantity.', {
      code: 'invalid_declared',
    });
  }
  const adjusted: Totals = {
    stock: stock.filter((line) => line.qty > 0),
    cash: input.cash,
    cheques: input.cheques,
    chequeCount: input.chequeCount,
  };
  const companyId = caller.companyId;
  const closingRef = db.doc(`companies/${companyId}/dayClosings/${input.closingId}`);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(closingRef);
    if (!snap.exists) throw new HttpsError('not-found', 'Closing not found.');
    const stored = readClosing(snap);
    authorize(caller, stored.distributorId);

    if (stored.status !== 'submitted' && stored.status !== 'adjusted') {
      throw wrongStatus(stored.status, 'adjusted');
    }
    const expected = expectedOrThrow(stored);
    const before = declaredOrThrow(stored);
    await unknownProducts(
      tx,
      db,
      companyId,
      adjusted.stock.map((line) => line.productId),
    );

    tx.update(closingRef, {
      declared: adjusted,
      differences: computeDifferences(expected, adjusted),
      status: 'adjusted',
      adjustedBy: caller.uid,
      adjustedAt: FieldValue.serverTimestamp(),
      history: FieldValue.arrayUnion({
        at: Timestamp.now(),
        by: caller.uid,
        note: input.note,
        before,
        after: adjusted,
      }),
    });
    return result(input.closingId, 'adjusted', false);
  });
}

// ------------------------------------------------------------- resolveShortage

/**
 * Closes an open shortage.
 *   recovered   the rep paid the value in cash: a cash book entry is made
 *   written_off the company bears the loss (a note is required)
 *   waived      the loss is forgiven (a note is required)
 * Goods that were missing leave the vehicle's balance (a 'writeoff' movement).
 * A loss above settings.stockAdjustApprovalValue needs an owner or a manager.
 */
export async function runResolveShortage(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<ShortageActionResult> {
  const input = parseInput(resolveShortageSchema, data);
  const resolution: Resolution = input.resolution;
  if (resolution !== 'recovered' && input.note === '') {
    throw new HttpsError('invalid-argument', 'A note is required.', { code: 'note_required' });
  }
  const companyId = caller.companyId;
  const companyRef = db.doc(`companies/${companyId}`);
  const shortageRef = companyRef.collection('repShortages').doc(input.shortageId);

  return db.runTransaction(async (tx) => {
    const [snap, companySnap] = await Promise.all([tx.get(shortageRef), tx.get(companyRef)]);
    if (!snap.exists) throw new HttpsError('not-found', 'Shortage not found.');
    const distributorId = text(snap.get('distributorId'));
    authorize(caller, distributorId);

    const rawStatus: unknown = snap.get('status');
    const status: ShortageStatus | null = isShortageStatus(rawStatus) ? rawStatus : null;
    if (status === resolution) {
      return {
        shortageId: input.shortageId,
        status: resolution,
        alreadyDone: true,
        movementId: '',
        cashbookId: '',
      };
    }
    if (status !== 'open') {
      throw new HttpsError(
        'failed-precondition',
        `This shortage is already ${status ?? 'closed'}.`,
        {
          code: 'wrong_status',
          status,
        },
      );
    }

    const rawKind: unknown = snap.get('kind');
    const kind: ShortageKind = isShortageKind(rawKind) ? rawKind : 'stock';
    const value: unknown = snap.get('valueAtCost');
    const cents = typeof value === 'number' && Number.isSafeInteger(value) ? value : 0;
    const threshold: unknown = companySnap.get('settings.stockAdjustApprovalValue');
    if (resolution !== 'recovered' && needsStaffApproval(cents, threshold, caller.role)) {
      throw new HttpsError(
        'permission-denied',
        'This is above the approval limit. An owner or a manager must decide it.',
        { code: 'approval_required' },
      );
    }

    const qtyRaw: unknown = snap.get('qty');
    const movement = planResolution(
      {
        id: input.shortageId,
        closingId: text(snap.get('closingId')),
        distributorId,
        vehicleId: text(snap.get('vehicleId')),
        kind,
        productId: text(snap.get('productId')),
        qty: typeof qtyRaw === 'number' ? qtyRaw : 0,
      },
      resolution,
      caller.uid,
      input.note,
    );

    let movementId = '';
    if (movement) {
      const allowNegative = companySnap.get('settings.allowNegativeStock') === true;
      const balances = await loadBalances(tx, companyRef, [movement]);
      const { failure, next } = simulate([movement], balances, allowNegative);
      if (failure) throw vehicleChanged();
      stageMovements(tx, db, companyId, [movement], next);
      movementId = movement.id;
    }

    let cashbookId = '';
    if (resolution === 'recovered') {
      // Cash taken from the rep: one cash book entry, keyed by the shortage so it can be made once.
      const entry = shortageRecoveryEntry({
        shortageId: input.shortageId,
        distributorId,
        amount: cents,
        date: colomboDate(),
        note: input.note,
      });
      if (entry) {
        cashbookId = entryId(entry.kind, entry.refId);
        createEntry(tx, companyRef, entry, caller.uid);
      }
    }

    tx.update(shortageRef, {
      status: resolution,
      note: input.note,
      resolvedBy: caller.uid,
      resolvedByRole: isStaffRole(caller.role) ? 'staff' : 'distributor',
      resolvedAt: FieldValue.serverTimestamp(),
      movementId,
      cashbookId,
    });
    return {
      shortageId: input.shortageId,
      status: resolution,
      alreadyDone: false,
      movementId,
      cashbookId,
    };
  });
}
