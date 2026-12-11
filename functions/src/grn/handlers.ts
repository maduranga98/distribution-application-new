import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { adminDb } from '../admin';
import { formatDocumentNumber, nextCounterValue, counterRef } from '../auth/counter';
import type { Caller } from '../auth/policy';
import { SELF_DISTRIBUTOR_ID, type CompanyMode } from '../auth/roles';
import { balanceId, storeLocation } from '../stock/locations';
import { loadBalances, simulate, stageMovements } from './ledger';
import {
  MAX_REASON_LENGTH,
  isGrnStatus,
  readItems,
  summariseDiscrepancy,
  type GrnItem,
  type GrnStatus,
} from './model';
import { notifyGrnSent, type SmsPort } from './notify';
import {
  checkReceipt,
  planReceipt,
  planReturnAll,
  planSend,
  readReceiptLines,
  stockShortages,
  type GrnForPlan,
  type PlannedMovement,
} from './plan';

/**
 * The GRN workflow. Each function checks who is calling, then does its whole
 * job in one Firestore transaction: the status change, the movements and the
 * balances either all happen or none does. Each is safe to repeat: a second
 * call on a GRN that is already in the target status changes nothing.
 *
 * Status moves only here:
 *   draft  -> sent       sendGrn     (also approved at once in direct mode)
 *   sent   -> approved   approveGrn
 *   sent   -> rejected   rejectGrn
 *   draft | sent -> cancelled   cancelGrn
 */

export type GrnActionResult = {
  grnId: string;
  grnNo: string;
  status: GrnStatus;
  /** True when the GRN was already in this status and nothing was changed. */
  alreadyDone: boolean;
};

const COMPANY_STAFF = ['owner', 'manager', 'store'] as const;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

function dataOf(data: unknown): Record<string, unknown> {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new HttpsError('invalid-argument', 'The request is not valid.');
  }
  return data as Record<string, unknown>;
}

function readGrnId(data: unknown): string {
  const grnId = dataOf(data).grnId;
  if (typeof grnId !== 'string' || !ID_PATTERN.test(grnId)) {
    throw new HttpsError('invalid-argument', 'Choose a GRN.');
  }
  return grnId;
}

function readReason(data: unknown, required: boolean): string {
  const raw = dataOf(data).reason;
  const reason = typeof raw === 'string' ? raw.trim() : '';
  if (required && reason === '') throw new HttpsError('invalid-argument', 'A reason is required.');
  if (reason.length > MAX_REASON_LENGTH) {
    throw new HttpsError('invalid-argument', 'The reason is too long.');
  }
  return reason;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

type StoredGrn = {
  status: GrnStatus | null;
  grnNo: string;
  distributorId: string;
  fromStoreId: string;
  rawItems: unknown;
};

function readStored(snap: FirebaseFirestore.DocumentSnapshot): StoredGrn {
  const status: unknown = snap.get('status');
  return {
    status: isGrnStatus(status) ? status : null,
    grnNo: text(snap.get('grnNo')),
    distributorId: text(snap.get('distributorId')),
    fromStoreId: text(snap.get('fromStoreId')),
    rawItems: snap.get('items'),
  };
}

function itemsOrThrow(raw: unknown): GrnItem[] {
  const items = readItems(raw);
  if (!items) {
    throw new HttpsError(
      'invalid-argument',
      'The GRN needs 1 to 50 product lines, each with a whole quantity and no product twice.',
    );
  }
  return items;
}

function historyEntry(status: GrnStatus, uid: string) {
  return FieldValue.arrayUnion({ status, at: Timestamp.now(), by: uid });
}

function result(
  grnId: string,
  grnNo: string,
  status: GrnStatus,
  alreadyDone: boolean,
): GrnActionResult {
  return { grnId, grnNo, status, alreadyDone };
}

function wrongStatus(status: GrnStatus | null, action: string): HttpsError {
  return new HttpsError(
    'failed-precondition',
    `A GRN that is ${status ?? 'in an unknown state'} cannot be ${action}.`,
    { code: 'wrong_status', status },
  );
}

function transitShort(): HttpsError {
  // Goods in transit are only ever moved by their own GRN; a gap means the books are damaged.
  return new HttpsError(
    'failed-precondition',
    'The goods in transit do not match this GRN. Ask the owner to rebuild the stock balances.',
    { code: 'transit_mismatch' },
  );
}

// ------------------------------------------------------------------- sendGrn

/** Who may send: company staff, or the distributor itself in a direct-mode company. */
function authorizeSend(caller: Caller, distributorId: string, mode: CompanyMode): void {
  if ((COMPANY_STAFF as readonly string[]).includes(caller.role)) return;
  if (
    caller.role === 'distributor' &&
    mode === 'direct' &&
    caller.distributorId !== null &&
    caller.distributorId === distributorId
  ) {
    return;
  }
  throw new HttpsError('permission-denied', 'You cannot send this GRN.');
}

export type SendDeps = { sms?: SmsPort };

/**
 * Validates the stock of a draft and sends it: the status becomes 'sent', the
 * GRN gets its number, and every line moves from the store to transit_{grnId}
 * (grn_out). In a direct-mode company the single distributor receives it at
 * once: the GRN is approved in the same transaction and the goods go on to the
 * distributor's warehouse (grn_in).
 */
export async function runSendGrn(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
  deps: SendDeps = {},
): Promise<GrnActionResult> {
  const grnId = readGrnId(data);
  const companyId = caller.companyId;
  const companyRef = db.doc(`companies/${companyId}`);
  const grnRef = companyRef.collection('grns').doc(grnId);

  const outcome = await db.runTransaction(async (tx) => {
    const [grnSnap, companySnap] = await Promise.all([tx.get(grnRef), tx.get(companyRef)]);
    if (!grnSnap.exists) throw new HttpsError('not-found', 'GRN not found.');
    const stored = readStored(grnSnap);
    const mode: CompanyMode =
      companySnap.get('settings.mode') === 'direct' ? 'direct' : 'principal';
    authorizeSend(caller, stored.distributorId, mode);

    if (stored.status === 'sent' || stored.status === 'approved') {
      return {
        done: result(grnId, stored.grnNo, stored.status, true),
        itemCount: 0,
        distributorId: stored.distributorId,
      };
    }
    if (stored.status !== 'draft') throw wrongStatus(stored.status, 'sent');

    const items = itemsOrThrow(stored.rawItems);
    if (!ID_PATTERN.test(stored.fromStoreId)) {
      throw new HttpsError('invalid-argument', 'Choose the store the goods come from.');
    }
    if (mode === 'direct' && stored.distributorId !== SELF_DISTRIBUTOR_ID) {
      throw new HttpsError('invalid-argument', 'In direct mode a GRN is for the company itself.');
    }
    if (mode === 'principal' && !ID_PATTERN.test(stored.distributorId)) {
      throw new HttpsError('invalid-argument', 'Choose the distributor.');
    }
    if (mode === 'principal' && stored.distributorId === SELF_DISTRIBUTOR_ID) {
      throw new HttpsError('invalid-argument', 'Choose a distributor.');
    }

    const counter = counterRef(companyId, 'grn', db);
    const productRefs = items.map((item) => companyRef.collection('products').doc(item.productId));
    const [storeSnap, distributorSnap, counterSnap, productSnaps] = await Promise.all([
      tx.get(companyRef.collection('stores').doc(stored.fromStoreId)),
      mode === 'principal'
        ? tx.get(companyRef.collection('distributors').doc(stored.distributorId))
        : Promise.resolve(null),
      tx.get(counter),
      tx.getAll(...productRefs),
    ]);

    if (!storeSnap.exists || storeSnap.get('active') === false) {
      throw new HttpsError('failed-precondition', 'The store is missing or inactive.');
    }
    if (distributorSnap && (!distributorSnap.exists || distributorSnap.get('active') === false)) {
      throw new HttpsError('failed-precondition', 'The distributor is missing or inactive.');
    }
    const missing = productSnaps.find((snap) => !snap.exists);
    if (missing) {
      throw new HttpsError('failed-precondition', 'A product on this GRN no longer exists.', {
        code: 'unknown_product',
        productId: missing.id,
      });
    }

    const rawPrefix: unknown = companySnap.get('settings.grnPrefix');
    const prefix = typeof rawPrefix === 'string' && rawPrefix !== '' ? rawPrefix : 'GRN';
    const counterValue = nextCounterValue(counterSnap);
    const grnNo = formatDocumentNumber(prefix, counterValue);
    const allowNegative = companySnap.get('settings.allowNegativeStock') === true;

    const direct = mode === 'direct';
    const sentItems = items.map((item) => ({
      ...item,
      qtyReceived: direct ? item.qtySent : null,
      shortageAction: null,
      reason: '',
    }));
    const plan: GrnForPlan = {
      id: grnId,
      grnNo,
      distributorId: stored.distributorId,
      fromStoreId: stored.fromStoreId,
      items: sentItems,
    };
    const movements: PlannedMovement[] = [
      ...planSend(plan, caller.uid),
      ...(direct ? planReceipt(plan, 'system') : []),
    ];

    const balances = await loadBalances(tx, companyRef, movements);
    if (!allowNegative) {
      const onHand = new Map(
        items.map((item) => [
          item.productId,
          balances.get(balanceId(storeLocation(stored.fromStoreId), item.productId)) ?? 0,
        ]),
      );
      const shortages = stockShortages(items, onHand);
      if (shortages.length > 0) {
        throw new HttpsError(
          'failed-precondition',
          'The store does not have enough stock for this GRN.',
          { code: 'insufficient_stock', shortages },
        );
      }
    }
    const { failure, next } = simulate(movements, balances, allowNegative);
    if (failure) {
      throw new HttpsError('failed-precondition', 'The store does not have enough stock.', {
        code: 'insufficient_stock',
        shortages: [
          {
            productId: failure.productId,
            name: items.find((item) => item.productId === failure.productId)?.name ?? '',
            available: failure.available,
            requested: failure.needed,
          },
        ],
      });
    }

    const status: GrnStatus = direct ? 'approved' : 'sent';
    tx.set(counter, { value: counterValue }, { merge: true });
    stageMovements(tx, db, companyId, movements, next);
    tx.update(grnRef, {
      status,
      grnNo,
      items: sentItems,
      sentAt: FieldValue.serverTimestamp(),
      sentBy: caller.uid,
      updatedAt: FieldValue.serverTimestamp(),
      statusHistory: historyEntry(status, caller.uid),
      ...(direct
        ? {
            approvedAt: FieldValue.serverTimestamp(),
            approvedBy: 'system',
            autoApproved: true,
            discrepancy: summariseDiscrepancy(sentItems),
          }
        : {}),
    });
    return {
      done: result(grnId, grnNo, status, false),
      itemCount: items.length,
      distributorId: stored.distributorId,
    };
  });

  if (outcome.done.status === 'sent' && !outcome.done.alreadyDone) {
    await notifyGrnSent(
      db,
      companyId,
      {
        id: grnId,
        grnNo: outcome.done.grnNo,
        distributorId: outcome.distributorId,
        itemCount: outcome.itemCount,
      },
      deps.sms,
    );
  }
  return outcome.done;
}

// ----------------------------------------------------------------- approveGrn

function requireOwnDistributor(caller: Caller, distributorId: string): void {
  if (
    caller.role !== 'distributor' ||
    caller.distributorId === null ||
    caller.distributorId !== distributorId
  ) {
    throw new HttpsError('permission-denied', 'This GRN is not addressed to your distributor.');
  }
}

/**
 * The distributor confirms what arrived. For each line: qtyReceived goes from
 * transit to the distributor's warehouse (grn_in); a shortage goes back from
 * transit to the store or is written off, as chosen, and needs a reason. The
 * status, the quantities, the discrepancy summary and all stock moves are one
 * transaction. A second approval finds the GRN approved and does nothing.
 */
export async function runApproveGrn(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<GrnActionResult> {
  const grnId = readGrnId(data);
  const lines = readReceiptLines(dataOf(data).lines);
  if (lines === null)
    throw new HttpsError('invalid-argument', 'The received quantities are not valid.');
  if (caller.role !== 'distributor') {
    throw new HttpsError('permission-denied', 'Only the distributor can approve a GRN.');
  }

  const companyRef = db.doc(`companies/${caller.companyId}`);
  const grnRef = companyRef.collection('grns').doc(grnId);

  return db.runTransaction(async (tx) => {
    const grnSnap = await tx.get(grnRef);
    if (!grnSnap.exists) throw new HttpsError('not-found', 'GRN not found.');
    const stored = readStored(grnSnap);
    requireOwnDistributor(caller, stored.distributorId);

    if (stored.status === 'approved') return result(grnId, stored.grnNo, 'approved', true);
    if (stored.status !== 'sent') throw wrongStatus(stored.status, 'approved');

    const items = itemsOrThrow(stored.rawItems);
    const checked = checkReceipt(items, lines);
    if (!checked.ok) {
      throw new HttpsError('invalid-argument', 'Check the received quantities.', {
        code: 'invalid_receipt',
        problems: checked.problems,
      });
    }

    const movements = planReceipt(
      {
        id: grnId,
        grnNo: stored.grnNo,
        distributorId: stored.distributorId,
        fromStoreId: stored.fromStoreId,
        items: checked.items,
      },
      caller.uid,
    );
    const balances = await loadBalances(tx, companyRef, movements);
    const { failure, next } = simulate(movements, balances, false);
    if (failure) throw transitShort();

    stageMovements(tx, db, caller.companyId, movements, next);
    tx.update(grnRef, {
      status: 'approved',
      items: checked.items,
      discrepancy: checked.discrepancy,
      approvedAt: FieldValue.serverTimestamp(),
      approvedBy: caller.uid,
      updatedAt: FieldValue.serverTimestamp(),
      statusHistory: historyEntry('approved', caller.uid),
    });
    return result(grnId, stored.grnNo, 'approved', false);
  });
}

// ------------------------------------------------------------------ rejectGrn

/** The distributor refuses the whole delivery: everything in transit returns to the store. */
export async function runRejectGrn(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<GrnActionResult> {
  const grnId = readGrnId(data);
  const reason = readReason(data, true);
  if (caller.role !== 'distributor') {
    throw new HttpsError('permission-denied', 'Only the distributor can reject a GRN.');
  }
  const companyRef = db.doc(`companies/${caller.companyId}`);
  const grnRef = companyRef.collection('grns').doc(grnId);

  return db.runTransaction(async (tx) => {
    const grnSnap = await tx.get(grnRef);
    if (!grnSnap.exists) throw new HttpsError('not-found', 'GRN not found.');
    const stored = readStored(grnSnap);
    requireOwnDistributor(caller, stored.distributorId);

    if (stored.status === 'rejected') return result(grnId, stored.grnNo, 'rejected', true);
    if (stored.status !== 'sent') throw wrongStatus(stored.status, 'rejected');

    const items = itemsOrThrow(stored.rawItems);
    const movements = planReturnAll(
      {
        id: grnId,
        grnNo: stored.grnNo,
        distributorId: stored.distributorId,
        fromStoreId: stored.fromStoreId,
        items,
      },
      'reject',
      caller.uid,
      reason,
    );
    const balances = await loadBalances(tx, companyRef, movements);
    const { failure, next } = simulate(movements, balances, false);
    if (failure) throw transitShort();

    stageMovements(tx, db, caller.companyId, movements, next);
    tx.update(grnRef, {
      status: 'rejected',
      rejectReason: reason,
      rejectedAt: FieldValue.serverTimestamp(),
      rejectedBy: caller.uid,
      updatedAt: FieldValue.serverTimestamp(),
      statusHistory: historyEntry('rejected', caller.uid),
    });
    return result(grnId, stored.grnNo, 'rejected', false);
  });
}

// ------------------------------------------------------------------ cancelGrn

/**
 * The company withdraws a GRN that has not been approved. A draft has moved no
 * stock; a sent GRN gets its transit movements reversed (the goods go back to
 * the store). An approved or rejected GRN cannot be cancelled.
 */
export async function runCancelGrn(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<GrnActionResult> {
  const grnId = readGrnId(data);
  const reason = readReason(data, false);
  if (!(COMPANY_STAFF as readonly string[]).includes(caller.role)) {
    throw new HttpsError('permission-denied', 'Only company staff can cancel a GRN.');
  }
  const companyRef = db.doc(`companies/${caller.companyId}`);
  const grnRef = companyRef.collection('grns').doc(grnId);

  return db.runTransaction(async (tx) => {
    const grnSnap = await tx.get(grnRef);
    if (!grnSnap.exists) throw new HttpsError('not-found', 'GRN not found.');
    const stored = readStored(grnSnap);

    if (stored.status === 'cancelled') return result(grnId, stored.grnNo, 'cancelled', true);
    if (stored.status !== 'draft' && stored.status !== 'sent') {
      throw wrongStatus(stored.status, 'cancelled');
    }

    const cancelFields = {
      status: 'cancelled',
      cancelReason: reason,
      cancelledAt: FieldValue.serverTimestamp(),
      cancelledBy: caller.uid,
      updatedAt: FieldValue.serverTimestamp(),
      statusHistory: historyEntry('cancelled', caller.uid),
    };

    if (stored.status === 'draft') {
      tx.update(grnRef, cancelFields);
      return result(grnId, stored.grnNo, 'cancelled', false);
    }

    const items = itemsOrThrow(stored.rawItems);
    const movements = planReturnAll(
      {
        id: grnId,
        grnNo: stored.grnNo,
        distributorId: stored.distributorId,
        fromStoreId: stored.fromStoreId,
        items,
      },
      'cancel',
      caller.uid,
      reason,
    );
    const balances = await loadBalances(tx, companyRef, movements);
    const { failure, next } = simulate(movements, balances, false);
    if (failure) throw transitShort();

    stageMovements(tx, db, caller.companyId, movements, next);
    tx.update(grnRef, cancelFields);
    return result(grnId, stored.grnNo, 'cancelled', false);
  });
}
