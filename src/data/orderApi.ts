import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import { t } from '../lib/i18n';
import type { OrderAction, OrderStatus } from '../lib/orderFlow';
import { isRecord, readInt, readText } from '../lib/readers';
import { formatQuantity } from '../lib/units';

export type PlaceOrderPayload = {
  distributorId?: string;
  clientRef: string;
  notes: string;
  lines: { productId: string; qty: number }[];
};

export type PlaceOrderResult = {
  orderId: string;
  orderNo: string;
  status: OrderStatus;
  /** The same submit had already been placed (a retry); nothing new was made. */
  alreadyDone: boolean;
};

export type AdvancePayload =
  | {
      action: 'accept';
      orderId: string;
      storeId: string;
      reason: string;
      lines: { productId: string; qtyAccepted: number }[];
    }
  | { action: 'sendToStore'; orderId: string }
  | {
      action: 'confirmSet';
      orderId: string;
      note: string;
      lines: { productId: string; qtySet: number }[];
    }
  | { action: 'bill'; orderId: string; creditOverride?: { reason: string } }
  | {
      action: 'dispatch';
      orderId: string;
      vehicleNo: string;
      driverName: string;
      driverPhone: string;
      expectedDate: string;
      note: string;
    }
  | { action: 'reject'; orderId: string; reason: string }
  | { action: 'cancel'; orderId: string; reason: string };

export type AdvanceResult = {
  orderId: string;
  orderNo: string;
  status: OrderStatus;
  alreadyDone: boolean;
  billId?: string;
  billNo?: string;
  grnId?: string;
  grnNo?: string;
};

const placeCall = httpsCallable<PlaceOrderPayload, PlaceOrderResult>(functions, 'placeOrder');
const advanceCall = httpsCallable<AdvancePayload, AdvanceResult>(functions, 'advanceOrder');

/** Places an order. Needs a connection; the server prices it and numbers it. */
export async function placeOrder(payload: PlaceOrderPayload): Promise<PlaceOrderResult> {
  return (await placeCall(payload)).data;
}

/** Moves an order one step. The only way an order's status changes. */
export async function advanceOrder(payload: AdvancePayload): Promise<AdvanceResult> {
  return (await advanceCall(payload)).data;
}

export type { OrderAction };

function errorParts(error: unknown): { code: string; message: string; details: unknown } {
  if (typeof error !== 'object' || error === null) return { code: '', message: '', details: null };
  const source = error as { code?: unknown; message?: unknown; details?: unknown };
  return {
    code: typeof source.code === 'string' ? source.code.replace(/^functions\//, '') : '',
    message: typeof source.message === 'string' ? source.message : '',
    details: source.details ?? null,
  };
}

/** A readable message for a failed placeOrder or advanceOrder call. */
export function orderErrorMessage(error: unknown): string {
  const { code, message, details } = errorParts(error);
  const info = isRecord(details) ? details : {};
  const reason = readText(info, 'code');

  if (reason === 'insufficient_stock') {
    const shortages: unknown[] = Array.isArray(info.shortages) ? (info.shortages as unknown[]) : [];
    const lines = shortages.flatMap((entry) => {
      if (!isRecord(entry)) return [];
      return [
        t('orders.error.shortageLine', {
          name: readText(entry, 'name'),
          available: formatQuantity(readInt(entry, 'available'), 1, 'pcs'),
          requested: formatQuantity(readInt(entry, 'requested'), 1, 'pcs'),
        }),
      ];
    });
    return [t('orders.error.insufficientStock'), ...lines].join(' ');
  }
  switch (reason) {
    case 'reason_required':
      return t('orders.error.reasonRequired');
    case 'wrong_status':
      return t('orders.error.wrongStatus', { status: readText(info, 'status') });
    case 'forbidden':
      return t('orders.error.forbidden');
    case 'direct_mode':
      return t('orders.error.directMode');
    case 'inactive_distributor':
      return t('orders.error.inactiveDistributor');
    case 'unavailable_product':
      return t('orders.error.unavailableProduct');
    case 'no_price':
      return t('orders.error.noPrice');
    case 'over_ordered':
      return t('orders.error.overOrdered');
    case 'nothing_accepted':
      return t('orders.error.nothingAccepted');
    case 'inactive_store':
      return t('orders.error.inactiveStore');
    case 'incomplete_set':
      return t('orders.error.incompleteSet');
    case 'over_accepted':
      return t('orders.error.overAccepted');
    case 'nothing_set':
      return t('orders.error.nothingSet');
    case 'nothing_to_bill':
      return t('orders.error.nothingToBill');
    case 'credit_limit_exceeded':
      return t('bills.error.creditExceeded');
    case 'credit_override_forbidden':
      return t('bills.error.overrideForbidden');
    case 'invalid_bill':
      return t('bills.error.invalidBill');
    case 'damaged_order':
      return t('orders.error.damaged');
    case 'invalid_phone':
      return t('orders.error.invalidPhone');
    case 'transit_mismatch':
      return t('orders.error.transitMismatch');
    default:
      break;
  }

  switch (code) {
    case 'permission-denied':
      return t('orders.error.forbidden');
    case 'unauthenticated':
      return t('orders.error.signIn');
    case 'unavailable':
    case 'deadline-exceeded':
      return t('orders.error.network');
    default:
      return message || t('error.generic');
  }
}
