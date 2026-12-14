import type { Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import {
  onDocumentCreated,
  onDocumentUpdated,
  onDocumentWritten,
} from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { adminDb } from '../admin';
import { readCaller } from '../auth/caller';
import { intOr } from '../billing/plan';
import { isPaymentStatus } from '../finance/model';
import { takesBack } from '../finance/plan';
import {
  applyAttendanceStats,
  applyBalanceChanges,
  applyInvoiceStats,
  applyMarketReturnStats,
  applyMovementStats,
  applyPaymentStats,
  applySmsStats,
  reverseInvoiceStats,
  reversePaymentStats,
} from './apply';
import {
  customerBalanceChanges,
  distributorBalanceChanges,
  isCancelledStatus,
  totalsDocId,
} from './model';

/**
 * The statistics triggers. Each retries on failure (retry: true); the markers
 * written with the counters make a retry, or a duplicate event, harmless.
 * Names end in "Stats" because the stock and finance functions already use
 * onInvoiceCreated and onPaymentCreated for the same documents.
 */

const COMPANY = 'companies/{companyId}';

function note(name: string, ids: Record<string, string>, status: string, reason: string): void {
  if (status === 'ignored' && reason !== 'not_counted') {
    logger.info(`${name}: not counted`, { ...ids, reason });
  }
}

/** A new rep sale or return, or company bill. */
export const onInvoiceCreatedStats = onDocumentCreated(
  { document: `${COMPANY}/invoices/{invoiceId}`, retry: true },
  async (event) => {
    const { companyId, invoiceId } = event.params;
    const result = await applyInvoiceStats(companyId, invoiceId, event.data?.data());
    note('Invoice stats', { companyId, invoiceId }, result.status, result.reason);
  },
);

/** A company bill that is cancelled leaves the billed totals. */
export const onInvoiceCancelledStats = onDocumentUpdated(
  { document: `${COMPANY}/invoices/{invoiceId}`, retry: true },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (after?.type !== 'distributor_sale') return;
    if (isCancelledStatus(before?.status) || !isCancelledStatus(after.status)) return;
    const { companyId, invoiceId } = event.params;
    const result = await reverseInvoiceStats(companyId, invoiceId);
    // The creation event has not been counted yet: fail so it is retried after it has.
    if (result.status === 'missing') throw new Error(`Bill ${invoiceId} is not counted yet`);
  },
);

/** A new payment. */
export const onPaymentCreatedStats = onDocumentCreated(
  { document: `${COMPANY}/payments/{paymentId}`, retry: true },
  async (event) => {
    const { companyId, paymentId } = event.params;
    const result = await applyPaymentStats(companyId, paymentId, event.data?.data());
    note('Payment stats', { companyId, paymentId }, result.status, result.reason);
  },
);

/** A payment that becomes bounced or cancelled leaves the collections, once. */
export const onPaymentStatusChangedStats = onDocumentUpdated(
  { document: `${COMPANY}/payments/{paymentId}`, retry: true },
  async (event) => {
    const before: unknown = event.data?.before.get('status');
    const after: unknown = event.data?.after.get('status');
    if (before === after || !isPaymentStatus(after) || !takesBack(after)) return;
    const { companyId, paymentId } = event.params;
    const result = await reversePaymentStats(companyId, paymentId);
    if (result.status === 'missing') throw new Error(`Payment ${paymentId} is not counted yet`);
  },
);

/** A new rep check-in. */
export const onAttendanceCreatedStats = onDocumentCreated(
  { document: `${COMPANY}/attendance/{attendanceId}`, retry: true },
  async (event) => {
    const result = await applyAttendanceStats(event.params.companyId, event.data?.data());
    note('Attendance stats', event.params, result.status, result.reason);
  },
);

/** A market return collected from a shop: its value at price joins the day's totals. */
export const onMarketReturnCreatedStats = onDocumentCreated(
  { document: `${COMPANY}/marketReturns/{returnNo}`, retry: true },
  async (event) => {
    const { companyId, returnNo } = event.params;
    const result = await applyMarketReturnStats(companyId, returnNo, event.data?.data());
    note('Market return stats', { companyId, returnNo }, result.status, result.reason);
  },
);

/** A new stock movement, counted by type. */
export const onStockMovementCreatedStats = onDocumentCreated(
  { document: `${COMPANY}/stockMovements/{movementId}`, retry: true },
  async (event) => {
    const { companyId, movementId } = event.params;
    await applyMovementStats(companyId, movementId, event.data?.data());
  },
);

/** An SMS log entry created or moved on (queued, sent, delivered, failed). */
export const onSmsLogWrittenStats = onDocumentWritten(
  { document: `${COMPANY}/smsLog/{smsId}`, retry: true },
  async (event) => {
    const after = event.data?.after;
    if (!after?.exists) return;
    const { companyId, smsId } = event.params;
    await applySmsStats(companyId, smsId, after.data());
  },
);

/** A shop's balance changed: keep the running "shops owe" totals. */
export const onCustomerBalanceStats = onDocumentWritten(
  { document: `${COMPANY}/customers/{customerId}`, retry: true },
  async (event) => {
    const changes = customerBalanceChanges(event.data?.before.data(), event.data?.after.data());
    await applyBalanceChanges(event.params.companyId, event.id, changes);
  },
);

/** A distributor's balance changed: keep the running "distributors owe" totals. */
export const onDistributorBalanceStats = onDocumentWritten(
  { document: `${COMPANY}/distributors/{distributorId}`, retry: true },
  async (event) => {
    const changes = distributorBalanceChanges(
      event.params.distributorId,
      event.data?.before.data(),
      event.data?.after.data(),
    );
    await applyBalanceChanges(event.params.companyId, event.id, changes);
  },
);

export type RebuildTotalsResult = { distributors: number; customers: number };

/**
 * Owners only. Recomputes statsTotals from the customers and distributors
 * themselves. Use it once after the statistics are first deployed (balances
 * that already exist were never counted) or if the totals ever drift. It reads
 * every customer on the server, so it is not for routine use; changes made
 * while it runs are corrected by the next run.
 */
export async function rebuildTotals(
  companyId: string,
  db: Firestore = adminDb(),
): Promise<RebuildTotalsResult> {
  const company = db.doc(`companies/${companyId}`);
  const shops = new Map<string, number>();
  const owed = new Map<string, number>();
  let customers = 0;

  for await (const doc of company.collection('customers').stream()) {
    const snap = doc as unknown as { get: (field: string) => unknown };
    const distributorId = snap.get('distributorId');
    if (typeof distributorId !== 'string' || distributorId === '') continue;
    customers += 1;
    shops.set(distributorId, (shops.get(distributorId) ?? 0) + intOr(snap.get('balance'), 0));
  }
  const distributorDocs = await company.collection('distributors').get();
  for (const doc of distributorDocs.docs) owed.set(doc.id, intOr(doc.get('balance'), 0));

  const ids = new Set<string>([...shops.keys(), ...owed.keys()]);
  const sum = (map: Map<string, number>) => [...map.values()].reduce((a, b) => a + b, 0);
  const batch = db.batch();
  batch.set(company.collection('statsTotals').doc(totalsDocId('')), {
    scope: 'company',
    distributorId: '',
    shopReceivable: sum(shops),
    distributorReceivable: sum(owed),
  });
  for (const id of ids) {
    batch.set(company.collection('statsTotals').doc(totalsDocId(id)), {
      scope: totalsDocId(id),
      distributorId: id,
      shopReceivable: shops.get(id) ?? 0,
      distributorReceivable: owed.get(id) ?? 0,
    });
  }
  await batch.commit();
  return { distributors: ids.size, customers };
}

/** Owners only: the callable behind the "rebuild totals" action. */
export const rebuildStatsTotals = onCall<unknown, Promise<RebuildTotalsResult>>(
  { timeoutSeconds: 540, memory: '512MiB' },
  callable('rebuildStatsTotals', async (request) => {
    const caller = readCaller(request);
    if (caller.role !== 'owner') {
      throw new HttpsError('permission-denied', 'Only owners can rebuild the totals.');
    }
    return rebuildTotals(caller.companyId);
  }),
);
