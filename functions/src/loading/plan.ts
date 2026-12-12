import { breaksZeroFloor } from '../stock/applyMovement';
import { distributorLocation } from '../stock/locations';
import type { MovementType } from '../stock/movement';
import { MAX_REASON_LENGTH, type LoadingLine } from './model';

/** The fields of a loading the stock plans need. */
export type LoadingForPlan = {
  id: string;
  loadingNo: string;
  distributorId: string;
  /** The vehicle's document id, which is also its stock location. */
  vehicleId: string;
  lines: readonly LoadingLine[];
};

export type MovementData = {
  type: MovementType;
  productId: string;
  qty: number;
  fromLocation: string;
  toLocation: string;
  refType: 'loading';
  refId: string;
  refNo: string;
  note: string;
  createdBy: string;
  distributorId: string;
};

export type PlannedMovement = { id: string; data: MovementData };

/** The two phases of a loading's stock life; each can happen once. */
export type Phase = 'load' | 'cancel';

const PHASE_CODE: Record<Phase, string> = { load: 'in', cancel: 'cx' };

/** Movement document id: ld_{loadingId}_{phase}_{line index}. Deterministic, so a retry cannot repeat it. */
export function loadingMovementId(loadingId: string, phase: Phase, index: number): string {
  return `ld_${loadingId}_${PHASE_CODE[phase]}_${index}`;
}

/** Posting: every line goes from the distributor's warehouse to the vehicle (type 'load'). */
export function planLoad(loading: LoadingForPlan, actor: string): PlannedMovement[] {
  return loading.lines.map((line, index) => ({
    id: loadingMovementId(loading.id, 'load', index),
    data: {
      type: 'load',
      productId: line.productId,
      qty: line.qty,
      fromLocation: distributorLocation(loading.distributorId),
      toLocation: loading.vehicleId,
      refType: 'loading',
      refId: loading.id,
      refNo: loading.loadingNo,
      note: '',
      createdBy: actor,
      distributorId: loading.distributorId,
    },
  }));
}

/** Cancelling: the loaded quantities go from the vehicle back to the warehouse (type 'unload'). */
export function planUnload(
  loading: LoadingForPlan,
  actor: string,
  reason: string,
): PlannedMovement[] {
  return loading.lines.map((line, index) => ({
    id: loadingMovementId(loading.id, 'cancel', index),
    data: {
      type: 'unload',
      productId: line.productId,
      qty: line.qty,
      fromLocation: loading.vehicleId,
      toLocation: distributorLocation(loading.distributorId),
      refType: 'loading',
      refId: loading.id,
      refNo: loading.loadingNo,
      note: reason.slice(0, MAX_REASON_LENGTH),
      createdBy: actor,
      distributorId: loading.distributorId,
    },
  }));
}

// --------------------------------------------------------------- availability

/** One line against the warehouse. `short` is what is missing; 0 when the line can be served. */
export type LineAvailability = {
  productId: string;
  name: string;
  available: number;
  requested: number;
  short: number;
};

/** Every line against the warehouse balances (`available` maps a product id to its quantity). */
export function availability(
  lines: readonly LoadingLine[],
  available: ReadonlyMap<string, number>,
): LineAvailability[] {
  return lines.map((line) => {
    const onHand = available.get(line.productId) ?? 0;
    return {
      productId: line.productId,
      name: line.name,
      available: onHand,
      requested: line.qty,
      short: Math.max(0, line.qty - onHand),
    };
  });
}

/**
 * The lines the warehouse cannot serve, by the rule the stock trigger applies
 * (breaksZeroFloor): none when the company allows negative stock. Checked
 * before anything is written, because the trigger marks a refused movement as
 * processed for good.
 */
export function shortLines(
  lines: readonly LoadingLine[],
  available: ReadonlyMap<string, number>,
  allowNegative: boolean,
): LineAvailability[] {
  return availability(lines, available).filter((line) =>
    breaksZeroFloor(line.available, -line.requested, allowNegative),
  );
}
