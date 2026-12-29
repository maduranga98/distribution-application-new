import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import type { ItemKind } from '../lib/purchasing';

export type OrderInput = {
  orderId: string;
  supplierId: string;
  date: string;
  expectedDate: string;
  addVat: boolean;
  note: string;
  lines: { kind: ItemKind; itemId: string; qty: number; unitPrice: number }[];
};

export type ReceiveInput = {
  requestId: string;
  orderId: string;
  storeId: string;
  date: string;
  supplierRef: string;
  note: string;
  lines: { index: number; qty: number }[];
};

const saveCall = httpsCallable<OrderInput, { orderId: string; poNo: string }>(
  functions,
  'savePurchaseOrder',
);
const closeCall = httpsCallable<{ orderId: string }, { orderId: string }>(
  functions,
  'closePurchaseOrder',
);
const receiveCall = httpsCallable<ReceiveInput, { receiptId: string; receiptNo: string }>(
  functions,
  'receivePurchase',
);
const cancelCall = httpsCallable<{ receiptId: string; reason: string }, { receiptId: string }>(
  functions,
  'cancelPurchaseReceipt',
);

export async function savePurchaseOrder(input: OrderInput) {
  return (await saveCall(input)).data;
}

export async function closePurchaseOrder(orderId: string) {
  return (await closeCall({ orderId })).data;
}

export async function receivePurchase(input: ReceiveInput) {
  return (await receiveCall(input)).data;
}

export async function cancelPurchaseReceipt(receiptId: string, reason: string) {
  return (await cancelCall({ receiptId, reason })).data;
}
