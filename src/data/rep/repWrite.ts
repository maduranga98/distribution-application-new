/**
 * Everything the rep app writes. Writes go to the device first and are sent
 * when there is a connection, so none of these waits for the server: the
 * outbox records the answer when it comes.
 */

import {
  collection,
  doc,
  serverTimestamp,
  writeBatch,
  type DocumentReference,
  type WriteBatch,
} from 'firebase/firestore';
import { db } from '../../firebase';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import {
  allocateOldestFirst,
  type CartLine,
  type OpenInvoice,
  type PayMode,
} from '../../lib/repBilling';
import {
  attendanceDoc,
  closingDoc,
  closingId,
  invoiceDoc,
  marketReturnDoc,
  marketReturnNumber,
  paymentDoc,
  type AttendanceKind,
  type Coordinates,
  type Declared,
  type MarketReturnLineInput,
  type PaymentInput,
  type RepIdentity,
  type ShopRef,
} from '../../lib/repDocs';
import { invoiceNumber } from '../../lib/repNumbers';
import { claimNumber } from './invoiceNumbers';
import { addEntry, markEntry } from './outbox';

function send(rep: RepIdentity, batch: WriteBatch, entries: [DocumentReference, string][]): void {
  for (const [ref, label] of entries) addEntry(rep.uid, ref.path, label);
  void batch.commit().then(
    () => entries.forEach(([ref]) => markEntry(rep.uid, ref.path, 'sent')),
    () => entries.forEach(([ref]) => markEntry(rep.uid, ref.path, 'failed')),
  );
}

const at = (rep: RepIdentity, name: string, id?: string) => {
  const col = collection(db, 'companies', rep.companyId, name);
  return id ? doc(col, id) : doc(col);
};

export class NoNumbersError extends Error {}

export type SaleRequest = {
  kind: 'sale' | 'return';
  prefix: string;
  shop: ShopRef;
  lines: CartLine[];
  payMode: PayMode;
  paidNow: number;
  total: number;
  chequeNo: string;
  chequeDate: string;
  bank: string;
  reference: string;
  holdReason: string;
  refInvoiceId?: string;
};

/** Writes the invoice and, when money was taken with it, its payment in one batch. */
export function saveInvoice(rep: RepIdentity, request: SaleRequest): string {
  const seq = claimNumber(rep);
  if (seq === null) throw new NoNumbersError();
  const date = todayColombo();
  const number = invoiceNumber(request.prefix, rep.repCode, seq);
  const invoiceRef = at(rep, 'invoices', number);
  const data = invoiceDoc(rep, { ...request, number, seq, date });
  const batch = writeBatch(db);
  batch.set(invoiceRef, { ...data, createdAt: serverTimestamp() });
  const entries: [DocumentReference, string][] = [
    [invoiceRef, `${number} · ${request.shop.name} · ${formatLkr(data.total)}`],
  ];

  const paid = request.payMode === 'cash' ? data.total : request.paidNow;
  if (request.kind === 'sale' && request.payMode !== 'credit' && paid > 0) {
    const paymentRef = at(rep, 'payments');
    batch.set(paymentRef, {
      ...paymentDoc(rep, {
        customerId: request.shop.id,
        amount: paid,
        method: request.payMode,
        reference: request.reference,
        chequeNo: request.chequeNo,
        chequeDate: request.chequeDate,
        bank: request.bank,
        note: '',
        allocations: [{ invoiceId: number, amount: paid }],
        date,
      }),
      createdAt: serverTimestamp(),
    });
    entries.push([paymentRef, paymentLabel(request.shop.name, paid)]);
  }
  send(rep, batch, entries);
  return number;
}

const paymentLabel = (shop: string, amount: number) =>
  `${t('repApp.outbox.payment')} · ${shop} · ${formatLkr(amount)}`;

/** A collection from a shop, set against its oldest unpaid invoices. */
export function saveCollection(
  rep: RepIdentity,
  shopName: string,
  input: Omit<PaymentInput, 'allocations' | 'date'>,
  open: readonly OpenInvoice[],
): string {
  const ref = at(rep, 'payments');
  const batch = writeBatch(db);
  batch.set(ref, {
    ...paymentDoc(rep, {
      ...input,
      allocations: allocateOldestFirst(input.amount, open),
      date: todayColombo(),
    }),
    createdAt: serverTimestamp(),
  });
  send(rep, batch, [[ref, paymentLabel(shopName, input.amount)]]);
  return ref.id;
}

export function saveAttendance(
  rep: RepIdentity,
  kind: AttendanceKind,
  location: Coordinates | null,
): void {
  const date = todayColombo();
  const ref = at(rep, 'attendance', `${rep.uid}_${date}_${kind}`);
  const batch = writeBatch(db);
  batch.set(ref, { ...attendanceDoc(rep, kind, date, location), createdAt: serverTimestamp() });
  send(rep, batch, [[ref, t(kind === 'in' ? 'repApp.outbox.checkIn' : 'repApp.outbox.checkOut')]]);
}

/** Submits the day, or sends new counts for a closing that was rejected. */
export function saveClosing(
  rep: RepIdentity,
  declared: Declared,
  note: string,
  rejectedVersion: number | null,
): void {
  const date = todayColombo();
  const ref = at(rep, 'dayClosings', closingId(rep.vehicleId, date));
  const data = closingDoc(rep, date, declared, note);
  const batch = writeBatch(db);
  if (rejectedVersion === null) {
    batch.set(ref, { ...data, submittedAt: serverTimestamp() });
  } else {
    batch.update(ref, {
      declared: data.declared,
      repNote: data.repNote,
      status: data.status,
      submittedBy: data.submittedBy,
      version: rejectedVersion + 1,
      submittedAt: serverTimestamp(),
    });
  }
  send(rep, batch, [[ref, `${t('repApp.outbox.closing')} · ${date}`]]);
}

export function saveMarketReturn(
  rep: RepIdentity,
  input: { customerId: string; shopName: string; note: string; lines: MarketReturnLineInput[] },
): string {
  const date = todayColombo();
  const random = crypto.randomUUID().slice(0, 6).toUpperCase();
  const returnNo = marketReturnNumber(rep.repCode, date, random);
  const ref = at(rep, 'marketReturns', returnNo);
  const batch = writeBatch(db);
  batch.set(ref, {
    ...marketReturnDoc(rep, { ...input, returnNo, date }),
    createdAt: serverTimestamp(),
  });
  send(rep, batch, [[ref, `${returnNo} · ${input.shopName}`]]);
  return returnNo;
}

/** A shop found on the road: it waits for the distributor to approve it. */
export function saveShopRequest(
  rep: RepIdentity,
  draft: { name: string; ownerName: string; phone: string; address: string; routeId: string },
): void {
  const ref = at(rep, 'customerRequests');
  const batch = writeBatch(db);
  batch.set(ref, {
    status: 'pending_approval',
    distributorId: rep.distributorId,
    repId: rep.uid,
    repName: rep.name,
    draft,
    createdBy: rep.uid,
    createdAt: serverTimestamp(),
  });
  send(rep, batch, [[ref, `${t('repApp.outbox.shop')} · ${draft.name}`]]);
}
