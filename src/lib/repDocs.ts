/**
 * The documents the rep app writes. The shapes are the company app's contract:
 * firestore.rules checks them and the Cloud Functions read them. `createdAt`
 * (and a closing's `submittedAt`) is added by the writer as a server timestamp.
 */

import { priceLine, type CartLine, type PayMode } from './repBilling';
import type { PaymentMethod } from './payments';

export type RepIdentity = {
  uid: string;
  companyId: string;
  distributorId: string;
  vehicleId: string;
  repCode: string;
  name: string;
};

export type ShopRef = { id: string; name: string; routeId: string };

export type InvoiceInput = {
  kind: 'sale' | 'return';
  number: string;
  seq: number;
  shop: ShopRef;
  lines: readonly CartLine[];
  payMode: PayMode;
  date: string;
  holdReason: string;
  /** The invoice a sales return gives goods back from. */
  refInvoiceId?: string;
};

export function invoiceDoc(rep: RepIdentity, input: InvoiceInput) {
  const lines = input.lines.map(priceLine);
  const reason = input.holdReason.trim();
  return {
    type: input.kind,
    number: input.number,
    invoiceSeq: input.seq,
    distributorId: rep.distributorId,
    repId: rep.uid,
    vehicleId: rep.vehicleId,
    customerId: input.shop.id,
    customerName: input.shop.name,
    routeId: input.shop.routeId,
    date: input.date,
    issueDate: input.date,
    // Money taken is recorded as a payment, which pays the invoice off; so
    // that it is never counted twice the invoice itself says nothing is paid.
    paymentType: input.kind === 'sale' && input.payMode === 'cash' ? 'cash' : 'credit',
    paidAmount: 0,
    total: lines.reduce((sum, line) => sum + line.lineTotal, 0),
    lines,
    createdBy: rep.uid,
    ...(reason ? { creditOverride: { reason } } : {}),
    ...(input.refInvoiceId ? { refInvoiceId: input.refInvoiceId } : {}),
  };
}

export type PaymentInput = {
  customerId: string;
  amount: number;
  method: PaymentMethod;
  reference: string;
  chequeNo: string;
  chequeDate: string;
  bank: string;
  note: string;
  allocations: { invoiceId: string; amount: number }[];
  date: string;
};

export function paymentDoc(rep: RepIdentity, input: PaymentInput) {
  const cheque = input.method === 'cheque';
  return {
    type: 'customer' as const,
    partyId: input.customerId,
    distributorId: rep.distributorId,
    repId: rep.uid,
    amount: input.amount,
    method: input.method,
    reference: input.reference.trim(),
    chequeNo: cheque ? input.chequeNo.trim() : '',
    chequeDate: cheque ? input.chequeDate : '',
    bank: cheque ? input.bank.trim() : '',
    postDated: cheque && input.chequeDate > input.date,
    note: input.note.trim(),
    allocations: input.allocations,
    receivedBy: rep.uid,
    createdBy: rep.uid,
    status: 'received' as const,
    date: input.date,
  };
}

export type Coordinates = { lat: number; lng: number; accuracy: number };
export type AttendanceKind = 'in' | 'out';

export function attendanceDoc(
  rep: RepIdentity,
  kind: AttendanceKind,
  date: string,
  at: Coordinates | null,
) {
  return {
    repId: rep.uid,
    distributorId: rep.distributorId,
    createdBy: rep.uid,
    kind,
    date,
    location: at,
  };
}

export type Declared = {
  stock: { productId: string; qty: number }[];
  cash: number;
  cheques: number;
  chequeCount: number;
};

export function closingId(vehicleId: string, date: string): string {
  return `${vehicleId}_${date}`;
}

export function closingDoc(rep: RepIdentity, date: string, declared: Declared, repNote: string) {
  return {
    distributorId: rep.distributorId,
    vehicleId: rep.vehicleId,
    repId: rep.uid,
    date,
    status: 'submitted' as const,
    declared,
    version: 1,
    submittedBy: rep.uid,
    repNote: repNote.trim(),
  };
}

export type MarketReturnLineInput = {
  productId: string;
  name: string;
  qty: number;
  reason: string;
  batchNo: string;
  expiryDate: string;
  unitCost: number;
  unitPrice: number;
};

export function marketReturnDoc(
  rep: RepIdentity,
  input: {
    returnNo: string;
    customerId: string;
    date: string;
    note: string;
    lines: readonly MarketReturnLineInput[];
  },
) {
  return {
    returnNo: input.returnNo,
    distributorId: rep.distributorId,
    repId: rep.uid,
    customerId: input.customerId,
    vehicleId: rep.vehicleId,
    date: input.date,
    lines: input.lines.map((line) => ({ ...line })),
    totalAtCost: input.lines.reduce((sum, l) => sum + l.qty * l.unitCost, 0),
    totalAtPrice: input.lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0),
    status: 'collected' as const,
    note: input.note.trim(),
  };
}

export function marketReturnNumber(repCode: string, date: string, random: string): string {
  return `MR-${repCode}-${date.replaceAll('-', '')}-${random}`;
}
