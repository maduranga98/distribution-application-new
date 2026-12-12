/**
 * Order fulfilment time: from an order being placed to it being dispatched,
 * read from the order's status history. Pure, so it is unit tested.
 */

import type { Order } from './orders';
import { averageOf } from './stats';

const MINUTE_MS = 60_000;

export type FulfilmentRow = {
  id: string;
  orderNo: string;
  distributorId: string;
  distributorName: string;
  placedAt: Date;
  dispatchedAt: Date;
  /** Whole minutes from placed to dispatched. */
  minutes: number;
};

/** The row for an order, or null when it has no placed time or was never dispatched. */
export function fulfilmentOf(order: Order): FulfilmentRow | null {
  const placed = order.history.find((entry) => entry.status === 'placed')?.at ?? order.createdAt;
  const dispatched = order.history.find((entry) => entry.status === 'dispatched')?.at ?? null;
  if (!placed || !dispatched) return null;
  const minutes = Math.round((dispatched.getTime() - placed.getTime()) / MINUTE_MS);
  if (minutes < 0) return null;
  return {
    id: order.id,
    orderNo: order.orderNo,
    distributorId: order.distributorId,
    distributorName: order.distributorName,
    placedAt: placed,
    dispatchedAt: dispatched,
    minutes,
  };
}

export function averageMinutes(rows: readonly FulfilmentRow[]): number {
  return averageOf(
    rows.reduce((sum, row) => sum + row.minutes, 0),
    rows.length,
  );
}

/** Minutes as "2 d 3 h", "5 h 10 m" or "12 m". */
export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const mins = total % 60;
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${mins} m`;
  return `${mins} m`;
}
