import { MAX_QUANTITY } from './limits';
import { isTracked, parseLocation, type ParsedLocation } from './locations';

export const MOVEMENT_TYPES = [
  'grn_out',
  'grn_in',
  'load',
  'unload',
  'sale',
  'return',
  'damage',
  'writeoff',
  'adjustment',
  'opening',
  'production',
  'purchase',
  'purchase_cancel',
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export function isMovementType(value: unknown): value is MovementType {
  return typeof value === 'string' && (MOVEMENT_TYPES as readonly string[]).includes(value);
}

/** A validated stock movement. `qty` is positive; direction comes from the two locations. */
export type Movement = {
  type: MovementType;
  productId: string;
  qty: number;
  from: ParsedLocation | null;
  to: ParsedLocation | null;
  /** The distributor that owns the vehicle or warehouse side, for read scoping. */
  distributorId: string | null;
};

export type MovementCheck = { ok: true; movement: Movement } | { ok: false; reason: string };

function optionalId(value: unknown): string | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  return typeof value === 'string' && value.length <= 100 ? value : undefined;
}

/**
 * Checks a stored movement document. The function re-checks everything the
 * rules check (and more) because movements are also written by the Admin SDK.
 */
export function checkMovement(data: unknown): MovementCheck {
  if (typeof data !== 'object' || data === null) {
    return { ok: false, reason: 'The movement is not a document.' };
  }
  const source = data as Record<string, unknown>;

  const type = source.type;
  if (!isMovementType(type)) return { ok: false, reason: 'Unknown movement type.' };

  const productId = source.productId;
  if (typeof productId !== 'string' || productId === '' || productId.length > 100) {
    return { ok: false, reason: 'The movement has no product.' };
  }

  const qty = source.qty;
  if (typeof qty !== 'number' || !Number.isSafeInteger(qty) || qty < 1 || qty > MAX_QUANTITY) {
    return { ok: false, reason: 'The quantity must be a whole number of at least 1.' };
  }

  const fromRaw = source.fromLocation ?? null;
  const toRaw = source.toLocation ?? null;
  const from = fromRaw === null ? null : parseLocation(fromRaw);
  const to = toRaw === null ? null : parseLocation(toRaw);
  if (fromRaw !== null && from === null) return { ok: false, reason: 'Invalid from location.' };
  if (toRaw !== null && to === null) return { ok: false, reason: 'Invalid to location.' };
  if (from === null && to === null) {
    return { ok: false, reason: 'A movement needs a from or a to location.' };
  }
  if (from && to && from.location === to.location) {
    return { ok: false, reason: 'From and to are the same location.' };
  }

  if (type === 'opening' && (from !== null || to === null)) {
    return { ok: false, reason: 'Opening stock has only a to location.' };
  }
  if (type === 'production' && (from !== null || to === null)) {
    return { ok: false, reason: 'Produced stock has only a to location.' };
  }
  if (type === 'purchase' && (from !== null || to === null)) {
    return { ok: false, reason: 'Bought stock has only a to location.' };
  }
  if (type === 'purchase_cancel' && (from === null || to !== null)) {
    return { ok: false, reason: 'A cancelled purchase has only a from location.' };
  }
  if (type === 'damage' && (from === null || to !== null)) {
    return { ok: false, reason: 'A damage movement has only a from location.' };
  }
  // Destroyed or expired goods leave a tracked location for the outside world.
  if (type === 'writeoff' && (from === null || to !== null)) {
    return { ok: false, reason: 'A write-off has only a from location.' };
  }
  // A market returns area is never sellable: goods leave it by inspection, not by sale.
  if (type === 'sale' && from?.kind === 'returns') {
    return { ok: false, reason: 'Stock in a returns area cannot be sold.' };
  }
  if (type === 'adjustment' && (from === null) === (to === null)) {
    return { ok: false, reason: 'An adjustment has exactly one of from and to.' };
  }

  const distributorId = optionalId(source.distributorId);
  if (distributorId === undefined) return { ok: false, reason: 'Invalid distributor.' };

  return { ok: true, movement: { type, productId, qty, from, to, distributorId } };
}

/** The tracked locations a movement changes, each with its signed change. */
export function legsOf(movement: Movement): { location: ParsedLocation; delta: number }[] {
  const legs: { location: ParsedLocation; delta: number }[] = [];
  if (movement.from && isTracked(movement.from)) {
    legs.push({ location: movement.from, delta: -movement.qty });
  }
  if (movement.to && isTracked(movement.to)) {
    legs.push({ location: movement.to, delta: movement.qty });
  }
  return legs;
}

/** The types a distributor may post by hand from the dashboard (the rules allow adjustment today). */
const DISTRIBUTOR_MANUAL_TYPES: readonly MovementType[] = ['adjustment', 'damage', 'writeoff'];

/**
 * The vehicles whose ownership must be checked before a movement is applied.
 * A distributor posts manual movements from the dashboard; the rules cannot look
 * a vehicle up, so they require the movement to name the distributor and this
 * check (run by applyMovement, from onStockMovementCreated) confirms every
 * vehicle on it belongs to that distributor. Movements written by functions
 * (GRN, sale, load) are not client-made and are not checked here.
 */
export function vehiclesToVerify(movement: Movement, refType: unknown): string[] {
  if (
    refType !== 'manual' ||
    movement.distributorId === null ||
    !DISTRIBUTOR_MANUAL_TYPES.includes(movement.type)
  ) {
    return [];
  }
  return [movement.from, movement.to]
    .filter((leg): leg is ParsedLocation => leg !== null && leg.kind === 'vehicle')
    .map((leg) => leg.id);
}
