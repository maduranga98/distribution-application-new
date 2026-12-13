import { distributorLocation } from '../stock/locations';
import {
  type Differences,
  type Resolution,
  type ShortageKind,
  type StockLine,
  type Totals,
} from './model';

/**
 * Pure planning for day closings: what differs, what stock moves, which
 * shortages open. Nothing here reads or writes Firestore.
 *
 * Per product line, with E = expected on the vehicle and D = declared by the rep:
 *   unload   min(D, E)  vehicle -> distributor warehouse   (nothing when it is 0)
 *   surplus  D - E      adjustment into the warehouse, flagged   (only when D > E)
 *   shortage E - D      an open repShortage; the missing goods STAY on the vehicle's
 *                       balance until the shortage is resolved   (only when D < E)
 * Money: a cash or cheque total handed in below the expected one opens a shortage.
 */

export type ClosingMovementData = {
  type: 'unload' | 'adjustment' | 'writeoff';
  productId: string;
  qty: number;
  fromLocation: string | null;
  toLocation: string | null;
  refType: 'closing' | 'repShortage';
  refId: string;
  refNo: string;
  note: string;
  createdBy: string;
  distributorId: string;
  /** Set on a surplus adjustment so reports can pick it out. */
  flagged?: boolean;
};

export type ClosingMovement = { id: string; data: ClosingMovementData };

export const SURPLUS_NOTE = 'closing surplus';

/** Movement ids are deterministic, so a retried approval cannot post anything twice. */
export function closingMovementId(
  closingId: string,
  phase: 'unload' | 'surplus',
  productId: string,
): string {
  return `clo_${closingId}_${phase === 'unload' ? 'ul' : 'sp'}_${productId}`;
}

export function shortageMovementId(shortageId: string): string {
  return `sh_${shortageId}_wo`;
}

export function shortageId(
  closingId: string,
  kind: ShortageKind,
  productId: string | null,
): string {
  return kind === 'stock' ? `sh_${closingId}_${productId ?? ''}` : `sh_${closingId}_${kind}`;
}

function byProduct(lines: readonly StockLine[]): Map<string, number> {
  return new Map(lines.map((line) => [line.productId, line.qty]));
}

/** Product ids of both lists, sorted, so plans are stable. */
export function productIdsOf(...lists: readonly (readonly StockLine[])[]): string[] {
  return [...new Set(lists.flatMap((list) => list.map((line) => line.productId)))].sort();
}

/** Declared minus expected per product, for the products that differ. A product on one side only counts as 0 on the other. */
export function diffStock(
  expected: readonly StockLine[],
  declared: readonly StockLine[],
): StockLine[] {
  const e = byProduct(expected);
  const d = byProduct(declared);
  const lines: StockLine[] = [];
  for (const productId of productIdsOf(expected, declared)) {
    const qty = (d.get(productId) ?? 0) - (e.get(productId) ?? 0);
    if (qty !== 0) lines.push({ productId, qty });
  }
  return lines;
}

export function computeDifferences(expected: Totals, declared: Totals): Differences {
  return {
    stock: diffStock(expected.stock, declared.stock),
    cash: declared.cash - expected.cash,
    cheques: declared.cheques - expected.cheques,
  };
}

// ------------------------------------------------------------ expected money

/** The fields of a payment that decide whether it counts towards a rep's day. */
export type PaymentForClosing = {
  type: unknown;
  method: unknown;
  status: unknown;
  amount: unknown;
};

export type MoneyTotals = { cash: number; cheques: number; chequeCount: number };

/**
 * What a rep should hand in from the payments they took: cash that was not
 * cancelled or bounced, and cheques still 'received' (not yet banked, bounced or
 * cancelled). Only payments from customers count; amounts are integer cents.
 */
export function summarisePayments(payments: readonly PaymentForClosing[]): MoneyTotals {
  let cash = 0;
  let cheques = 0;
  let chequeCount = 0;
  for (const payment of payments) {
    const { amount } = payment;
    if (
      payment.type !== 'customer' ||
      typeof amount !== 'number' ||
      !Number.isSafeInteger(amount)
    ) {
      continue;
    }
    if (amount < 1) continue;
    if (
      payment.method === 'cash' &&
      payment.status !== 'cancelled' &&
      payment.status !== 'bounced'
    ) {
      cash += amount;
    } else if (payment.method === 'cheque' && payment.status === 'received') {
      cheques += amount;
      chequeCount += 1;
    }
  }
  return { cash, cheques, chequeCount };
}

// ------------------------------------------------------------------ approval

export type ClosingForPlan = {
  id: string;
  distributorId: string;
  vehicleId: string;
  repId: string;
  expected: Totals;
  declared: Totals;
};

export type PlannedShortage = {
  id: string;
  kind: ShortageKind;
  /** '' for cash and cheque shortages. */
  productId: string;
  /** Missing base units; 0 for cash and cheque shortages. */
  qty: number;
  /** Cents of money short, for cash and cheque shortages; 0 for goods (priced at cost by the caller). */
  amount: number;
};

export type PlannedHandover = {
  id: string;
  expectedCash: number;
  receivedCash: number;
  difference: number;
  expectedCheques: number;
  receivedCheques: number;
  chequeDifference: number;
};

export type ClosingPlan = {
  movements: ClosingMovement[];
  shortages: PlannedShortage[];
  surplus: StockLine[];
  /** Null when cash and cheques both match. */
  handover: PlannedHandover | null;
};

export function planClosing(closing: ClosingForPlan, actor: string): ClosingPlan {
  const expected = byProduct(closing.expected.stock);
  const declared = byProduct(closing.declared.stock);
  const vehicle = closing.vehicleId;
  const warehouse = distributorLocation(closing.distributorId);
  const movements: ClosingMovement[] = [];
  const shortages: PlannedShortage[] = [];
  const surplus: StockLine[] = [];

  const base = (productId: string, qty: number) => ({
    productId,
    qty,
    refType: 'closing' as const,
    refId: closing.id,
    refNo: closing.id,
    createdBy: actor,
    distributorId: closing.distributorId,
  });

  for (const productId of productIdsOf(closing.expected.stock, closing.declared.stock)) {
    const e = expected.get(productId) ?? 0;
    const d = declared.get(productId) ?? 0;
    const unload = Math.min(d, e);
    if (unload > 0) {
      movements.push({
        id: closingMovementId(closing.id, 'unload', productId),
        data: {
          ...base(productId, unload),
          type: 'unload',
          fromLocation: vehicle,
          toLocation: warehouse,
          note: '',
        },
      });
    }
    if (d > e) {
      surplus.push({ productId, qty: d - e });
      movements.push({
        id: closingMovementId(closing.id, 'surplus', productId),
        data: {
          ...base(productId, d - e),
          type: 'adjustment',
          fromLocation: null,
          toLocation: warehouse,
          note: SURPLUS_NOTE,
          flagged: true,
        },
      });
    }
    if (d < e) {
      shortages.push({
        id: shortageId(closing.id, 'stock', productId),
        kind: 'stock',
        productId,
        qty: e - d,
        amount: 0,
      });
    }
  }

  const cashDifference = closing.declared.cash - closing.expected.cash;
  const chequeDifference = closing.declared.cheques - closing.expected.cheques;
  if (cashDifference < 0) {
    shortages.push({
      id: shortageId(closing.id, 'cash', null),
      kind: 'cash',
      productId: '',
      qty: 0,
      amount: -cashDifference,
    });
  }
  if (chequeDifference < 0) {
    shortages.push({
      id: shortageId(closing.id, 'cheque', null),
      kind: 'cheque',
      productId: '',
      qty: 0,
      amount: -chequeDifference,
    });
  }

  const handover: PlannedHandover | null =
    cashDifference === 0 && chequeDifference === 0
      ? null
      : {
          id: closing.id,
          expectedCash: closing.expected.cash,
          receivedCash: closing.declared.cash,
          difference: cashDifference,
          expectedCheques: closing.expected.cheques,
          receivedCheques: closing.declared.cheques,
          chequeDifference,
        };

  return { movements, shortages, surplus, handover };
}

/** Value of missing goods at cost, in cents. */
export function valueAtCost(qty: number, costCents: unknown): number {
  const cost =
    typeof costCents === 'number' && Number.isSafeInteger(costCents) && costCents > 0
      ? costCents
      : 0;
  return qty * cost;
}

// ---------------------------------------------------------------- shortages

export type ShortageForPlan = {
  id: string;
  closingId: string;
  distributorId: string;
  vehicleId: string;
  kind: ShortageKind;
  productId: string;
  qty: number;
};

/**
 * Closing a goods shortage takes the missing goods off the vehicle's balance with
 * a 'writeoff' movement, whichever way it is resolved: they are gone either
 * way, the resolution says who bears the cost. Cash and cheque shortages move no stock.
 */
export function planResolution(
  shortage: ShortageForPlan,
  resolution: Resolution,
  actor: string,
  note: string,
): ClosingMovement | null {
  if (shortage.kind !== 'stock' || shortage.qty < 1) return null;
  const label =
    resolution === 'recovered' ? 'rep shortage recovered' : `rep shortage ${resolution}`;
  return {
    id: shortageMovementId(shortage.id),
    data: {
      type: 'writeoff',
      productId: shortage.productId,
      qty: shortage.qty,
      fromLocation: shortage.vehicleId,
      toLocation: null,
      refType: 'repShortage',
      refId: shortage.id,
      refNo: shortage.closingId,
      note: note === '' ? label : `${label}: ${note}`.slice(0, 500),
      createdBy: actor,
      distributorId: shortage.distributorId,
    },
  };
}

/**
 * Whether a loss of `valueCents` needs an owner or a manager. A threshold of 0
 * (or none) means no limit, as for stock adjustments. A distributor may resolve
 * a loss only up to the threshold.
 */
export function needsStaffApproval(
  valueCents: number,
  threshold: unknown,
  role: 'owner' | 'manager' | 'store' | 'distributor' | 'rep',
): boolean {
  if (role === 'owner' || role === 'manager') return false;
  const limit = typeof threshold === 'number' && Number.isSafeInteger(threshold) ? threshold : 0;
  return limit > 0 && valueCents > limit;
}
