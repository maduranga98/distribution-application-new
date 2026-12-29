import type { BillStatus, OrderStatus } from '../../lib/purchasing';

export const ORDER_TONES = {
  open: 'info',
  partial: 'warning',
  received: 'success',
  closed: 'neutral',
  cancelled: 'neutral',
} as const satisfies Record<OrderStatus, string>;

export const BILL_TONES = {
  unpaid: 'warning',
  paid: 'success',
  cancelled: 'neutral',
  none: 'neutral',
} as const satisfies Record<BillStatus, string>;
