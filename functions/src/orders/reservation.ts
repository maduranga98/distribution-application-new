/**
 * Stock reservation arithmetic, kept free of Firestore so it can be tested on
 * its own.
 *
 * Stock is reserved per store and product. A reservation holds a quantity
 * while its status is 'reserved' (from accept) or 'picked' (from set, when its
 * quantity is fixed to what the store actually set aside). The goods stay in
 * the store's balance until the GRN is sent, so a picked reservation keeps
 * holding them; it ends as 'dispatched' when the goods leave, or 'released'
 * when the order is cancelled or rejected.
 *
 *   available = on hand - reserved
 */

export const RESERVATION_STATUSES = ['reserved', 'picked', 'dispatched', 'released'] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export function isReservationStatus(value: unknown): value is ReservationStatus {
  return typeof value === 'string' && (RESERVATION_STATUSES as readonly string[]).includes(value);
}

/** Whether a reservation in this status still holds stock. */
export function isHolding(status: ReservationStatus): boolean {
  return status === 'reserved' || status === 'picked';
}

export function availableQty(onHand: number, reserved: number): number {
  return onHand - reserved;
}

export type Shortage = {
  productId: string;
  name: string;
  available: number;
  requested: number;
};

export type ReserveRequest = { productId: string; name: string; qty: number };

/**
 * The lines that ask for more than is available. Nothing is short when the
 * company allows negative stock. A line that asks for 0 is never short.
 */
export function reservationShortages(
  lines: readonly ReserveRequest[],
  onHand: ReadonlyMap<string, number>,
  reserved: ReadonlyMap<string, number>,
  allowNegative: boolean,
): Shortage[] {
  if (allowNegative) return [];
  const short: Shortage[] = [];
  for (const line of lines) {
    if (line.qty <= 0) continue;
    const available = availableQty(
      onHand.get(line.productId) ?? 0,
      reserved.get(line.productId) ?? 0,
    );
    if (line.qty > available) {
      short.push({
        productId: line.productId,
        name: line.name,
        available: Math.max(0, available),
        requested: line.qty,
      });
    }
  }
  return short;
}

/** A reservation as stored: what it holds now and in which status. */
export type Held = { productId: string; qty: number; status: ReservationStatus };

/** The quantity a reservation holds right now (0 once dispatched or released). */
export function heldQty(held: Pick<Held, 'qty' | 'status'> | null): number {
  return held && isHolding(held.status) ? held.qty : 0;
}

/**
 * The change to the reserved total of each product when the held reservations
 * are all released (a cancel or a reject): minus what each one held.
 */
export function releaseDeltas(held: readonly Held[]): Map<string, number> {
  const deltas = new Map<string, number>();
  for (const item of held) {
    const qty = heldQty(item);
    if (qty > 0) deltas.set(item.productId, (deltas.get(item.productId) ?? 0) - qty);
  }
  return deltas;
}

export type SetLine = { productId: string; accepted: number; set: number };

export type SetPlanLine = {
  productId: string;
  /** What the reservation holds after the store has set the goods. */
  held: number;
  /** The change to the product's reserved total (never above 0: set cannot exceed accepted). */
  delta: number;
  status: 'picked' | 'released';
};

/**
 * What confirming the set does to each reservation. The reservation takes the
 * quantity actually set, the shortfall goes back to available, and a line
 * that was set at 0 is released. `previous` is what each reservation held (0 if
 * there is none).
 */
export function planSet(
  lines: readonly SetLine[],
  previous: ReadonlyMap<string, number>,
): SetPlanLine[] {
  return lines.map((line) => {
    const before = previous.get(line.productId) ?? 0;
    return {
      productId: line.productId,
      held: line.set,
      delta: line.set - before,
      status: line.set > 0 ? 'picked' : 'released',
    };
  });
}

/** The new reserved total of a product after a change, never below 0. */
export function applyDelta(current: number, delta: number): number {
  return Math.max(0, current + delta);
}
