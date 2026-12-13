import type { MessageKey } from './i18n';
import { isOrderStatus, type OrderStatus } from './orderFlow';
import { isRecord, readDate, readInt, readText } from './readers';

/** One bell entry about an order event. The functions store facts; the text is made here. */
export type OrderNotification = {
  id: string;
  /** 'order' for an order event; 'sms' for a message that failed for good; 'loading' for a cancelled loading; 'finance' for a balance drift. */
  kind: 'order' | 'sms' | 'finance' | 'loading' | 'credit' | 'cheques';
  audience: 'company' | 'store' | 'distributor';
  orderId: string;
  orderNo: string;
  /** For a loading note. */
  loadingId: string;
  loadingNo: string;
  status: OrderStatus;
  distributorName: string;
  lineCount: number;
  /** For a finance note: how many balances differ from their documents. */
  count: number;
  /** For a cheques or credit note: which kind ('due' or 'stale'), or ''. */
  variant: string;
  createdAt: Date | null;
};

export function parseNotification(id: string, raw: unknown): OrderNotification {
  const data = isRecord(raw) ? raw : {};
  const audience = readText(data, 'audience');
  const status = data.status;
  return {
    id,
    kind:
      data.kind === 'sms' ||
      data.kind === 'finance' ||
      data.kind === 'loading' ||
      data.kind === 'credit' ||
      data.kind === 'cheques'
        ? data.kind
        : 'order',
    audience: audience === 'store' || audience === 'distributor' ? audience : 'company',
    orderId: readText(data, 'orderId'),
    orderNo: readText(data, 'orderNo'),
    loadingId: readText(data, 'loadingId'),
    loadingNo: readText(data, 'loadingNo'),
    status: isOrderStatus(status) ? status : 'placed',
    distributorName: readText(data, 'distributorName'),
    lineCount: readInt(data, 'lineCount'),
    count: readInt(data, 'count'),
    variant: readText(data, 'type'),
    createdAt: readDate(data, 'createdAt'),
  };
}

/** The message key of an event, as seen by the audience it was written for. */
export function notificationKey(
  note: Pick<OrderNotification, 'status' | 'audience'> &
    Partial<Pick<OrderNotification, 'kind' | 'variant'>>,
): MessageKey {
  if (note.kind === 'sms') return 'notifications.sms.failed';
  if (note.kind === 'finance') return 'notifications.finance.drift';
  if (note.kind === 'loading') return 'notifications.loading.cancelled';
  if (note.kind === 'credit') return 'notifications.credit.risk';
  if (note.kind === 'cheques') {
    return note.variant === 'stale' ? 'notifications.cheques.stale' : 'notifications.cheques.due';
  }
  if (note.status === 'cancelled') {
    return note.audience === 'company'
      ? 'notifications.order.cancelledByDistributor'
      : 'notifications.order.cancelledByCompany';
  }
  return `notifications.order.${note.status}` as MessageKey;
}

export function sortNewestFirst(notes: readonly OrderNotification[]): OrderNotification[] {
  return [...notes].sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
}

/** How many notes arrived after the user last opened the bell. */
export function unreadCount(notes: readonly OrderNotification[], lastSeen: number): number {
  return notes.filter((note) => (note.createdAt?.getTime() ?? 0) > lastSeen).length;
}

/** The latest arrival time among the notes, to store as "seen" when the bell is opened. */
export function newestTime(notes: readonly OrderNotification[], fallback: number): number {
  return notes.reduce((latest, note) => Math.max(latest, note.createdAt?.getTime() ?? 0), fallback);
}
