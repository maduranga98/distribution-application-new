import { MAX_QUANTITY } from '../stock/limits';
import { distributorLocation, storeLocation, transitLocation } from '../stock/locations';
import type { MovementType } from '../stock/movement';
import {
  MAX_NOTE_LENGTH,
  MAX_REASON_LENGTH,
  isShortageAction,
  summariseDiscrepancy,
  type Discrepancy,
  type GrnItem,
} from './model';

/** The fields of a GRN the stock plans need. */
export type GrnForPlan = {
  id: string;
  grnNo: string;
  distributorId: string;
  fromStoreId: string;
  items: readonly GrnItem[];
};

export type MovementData = {
  type: MovementType;
  productId: string;
  qty: number;
  fromLocation: string | null;
  toLocation: string | null;
  refType: 'grn';
  refId: string;
  refNo: string;
  note: string;
  createdBy: string;
  distributorId: string;
};

export type PlannedMovement = { id: string; data: MovementData };

/** The phases of a GRN's stock life, used in movement ids so each can happen once. */
export type Phase = 'out' | 'in' | 'short' | 'reject' | 'cancel';

const PHASE_CODE: Record<Phase, string> = {
  out: 'out',
  in: 'in',
  short: 'sh',
  reject: 'rj',
  cancel: 'cx',
};

/** Movement document id: grn_{grnId}_{phase}_{line index}. Deterministic, so a retry cannot repeat it. */
export function grnMovementId(grnId: string, phase: Phase, index: number): string {
  return `grn_${grnId}_${PHASE_CODE[phase]}_${index}`;
}

function base(
  grn: GrnForPlan,
  item: GrnItem,
  qty: number,
  actor: string,
): Pick<
  MovementData,
  'productId' | 'qty' | 'refType' | 'refId' | 'refNo' | 'createdBy' | 'distributorId'
> {
  return {
    productId: item.productId,
    qty,
    refType: 'grn',
    refId: grn.id,
    refNo: grn.grnNo,
    createdBy: actor,
    distributorId: grn.distributorId,
  };
}

/** Sending: every line leaves the store for the GRN's transit location (grn_out). */
export function planSend(grn: GrnForPlan, actor: string): PlannedMovement[] {
  return grn.items.map((item, index) => ({
    id: grnMovementId(grn.id, 'out', index),
    data: {
      ...base(grn, item, item.qtySent, actor),
      type: 'grn_out',
      fromLocation: storeLocation(grn.fromStoreId),
      toLocation: transitLocation(grn.id),
      note: '',
    },
  }));
}

/**
 * Receiving: what arrived goes from transit to the distributor (grn_in). A
 * shortage goes back from transit to the store (a 'return' movement) or leaves
 * the system as a loss (a 'damage' movement with no destination), as chosen.
 * Items must already carry qtyReceived and, for a shortage, the action.
 */
export function planReceipt(grn: GrnForPlan, actor: string): PlannedMovement[] {
  const planned: PlannedMovement[] = [];
  for (const [index, item] of grn.items.entries()) {
    const received = item.qtyReceived ?? item.qtySent;
    const short = item.qtySent - received;
    if (received > 0) {
      planned.push({
        id: grnMovementId(grn.id, 'in', index),
        data: {
          ...base(grn, item, received, actor),
          type: 'grn_in',
          fromLocation: transitLocation(grn.id),
          toLocation: distributorLocation(grn.distributorId),
          note: '',
        },
      });
    }
    if (short > 0) {
      const note = item.reason.slice(0, MAX_NOTE_LENGTH);
      planned.push({
        id: grnMovementId(grn.id, 'short', index),
        data:
          item.shortageAction === 'writeOff'
            ? {
                ...base(grn, item, short, actor),
                type: 'damage',
                fromLocation: transitLocation(grn.id),
                toLocation: null,
                note,
              }
            : {
                ...base(grn, item, short, actor),
                type: 'return',
                fromLocation: transitLocation(grn.id),
                toLocation: storeLocation(grn.fromStoreId),
                note,
              },
      });
    }
  }
  return planned;
}

/** Rejecting or cancelling: everything in transit goes back to the store (a 'return' movement). */
export function planReturnAll(
  grn: GrnForPlan,
  phase: 'reject' | 'cancel',
  actor: string,
  note: string,
): PlannedMovement[] {
  return grn.items.map((item, index) => ({
    id: grnMovementId(grn.id, phase, index),
    data: {
      ...base(grn, item, item.qtySent, actor),
      type: 'return',
      fromLocation: transitLocation(grn.id),
      toLocation: storeLocation(grn.fromStoreId),
      note: note.slice(0, MAX_NOTE_LENGTH),
    },
  }));
}

// ---------------------------------------------------------------- stock check

export type StockShortage = {
  productId: string;
  name: string;
  available: number;
  requested: number;
};

/** The lines the store cannot cover. `available` maps a product id to the store's balance. */
export function stockShortages(
  items: readonly GrnItem[],
  available: ReadonlyMap<string, number>,
): StockShortage[] {
  const shortages: StockShortage[] = [];
  for (const item of items) {
    const onHand = available.get(item.productId) ?? 0;
    if (onHand < item.qtySent) {
      shortages.push({
        productId: item.productId,
        name: item.name,
        available: onHand,
        requested: item.qtySent,
      });
    }
  }
  return shortages;
}

// -------------------------------------------------------------------- receipt

/** One line of what the distributor counted, as sent by the client (untrusted). */
export type ReceiptLine = {
  productId: unknown;
  qtyReceived: unknown;
  reason?: unknown;
  shortageAction?: unknown;
};

export type ReceiptProblemCode =
  | 'unknown_product'
  | 'duplicate_line'
  | 'invalid_quantity'
  | 'over_received'
  | 'reason_required'
  | 'action_required';

export type ReceiptProblem = { productId: string; code: ReceiptProblemCode };

export type ReceiptCheck =
  | { ok: true; items: GrnItem[]; discrepancy: Discrepancy }
  | { ok: false; problems: ReceiptProblem[] };

/**
 * Pure: applies the distributor's counts to the GRN items. A product with no
 * line is taken as fully received. A quantity above what was sent is refused
 * (goods cannot appear from nowhere); every shortage needs a reason and a
 * choice of return to store or write off.
 */
export function checkReceipt(
  items: readonly GrnItem[],
  lines: readonly ReceiptLine[],
): ReceiptCheck {
  const problems: ReceiptProblem[] = [];
  const byProduct = new Map(items.map((item) => [item.productId, item]));
  const counted = new Map<string, ReceiptLine>();

  for (const line of lines) {
    const productId = typeof line.productId === 'string' ? line.productId : '';
    if (!byProduct.has(productId)) {
      problems.push({ productId, code: 'unknown_product' });
    } else if (counted.has(productId)) {
      problems.push({ productId, code: 'duplicate_line' });
    } else {
      counted.set(productId, line);
    }
  }

  const received: GrnItem[] = items.map((item) => {
    const line = counted.get(item.productId);
    if (!line) {
      return { ...item, qtyReceived: item.qtySent, shortageAction: null, reason: '' };
    }
    const qty = line.qtyReceived;
    if (typeof qty !== 'number' || !Number.isSafeInteger(qty) || qty < 0 || qty > MAX_QUANTITY) {
      problems.push({ productId: item.productId, code: 'invalid_quantity' });
      return item;
    }
    if (qty > item.qtySent) {
      problems.push({ productId: item.productId, code: 'over_received' });
      return item;
    }
    if (qty === item.qtySent) {
      return { ...item, qtyReceived: qty, shortageAction: null, reason: '' };
    }
    const reason = typeof line.reason === 'string' ? line.reason.trim() : '';
    if (reason === '' || reason.length > MAX_REASON_LENGTH) {
      problems.push({ productId: item.productId, code: 'reason_required' });
    }
    if (!isShortageAction(line.shortageAction)) {
      problems.push({ productId: item.productId, code: 'action_required' });
    }
    return {
      ...item,
      qtyReceived: qty,
      shortageAction: isShortageAction(line.shortageAction) ? line.shortageAction : null,
      reason,
    };
  });

  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, items: received, discrepancy: summariseDiscrepancy(received) };
}

/** Reads the `lines` of an approval request; null when it is not a list of objects. */
export function readReceiptLines(raw: unknown): ReceiptLine[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return null;
  const lines: ReceiptLine[] = [];
  for (const entry of raw as unknown[]) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return null;
    const source = entry as Record<string, unknown>;
    lines.push({
      productId: source.productId,
      qtyReceived: source.qtyReceived,
      reason: source.reason,
      shortageAction: source.shortageAction,
    });
  }
  return lines;
}
