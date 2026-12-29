/**
 * Raw materials of the company: the record, its units and the stock math.
 *
 * Raw materials are the company's own. They are kept apart from products in
 * their own collections (rawMaterials, materialBalances, materialMovements),
 * so they never appear in a price list, an order, a bill or a distributor's stock.
 *
 * Quantities are whole base units: grams, millilitres, millimetres or pieces.
 * Cost is integer LKR cents per display unit (per kg, litre, metre or piece).
 */

import { z } from 'zod';
import { MAX_PRICE_CENTS } from './pricing';
import { isRecord, readBool, readInt, readText } from './readers';

export const MATERIAL_UNITS = ['kg', 'l', 'm', 'pcs'] as const;
export type MaterialUnit = (typeof MATERIAL_UNITS)[number];

/** Base units in one display unit. */
export const UNIT_FACTOR: Record<MaterialUnit, number> = { kg: 1000, l: 1000, m: 1000, pcs: 1 };

/** Largest quantity in base units on one record. */
export const MAX_MATERIAL_QTY = 1_000_000_000_000;

export type Material = {
  id: string;
  code: string;
  name: string;
  unit: MaterialUnit;
  /** Cents per display unit: the latest price paid, or the one typed on the material. */
  cost: number;
  /** In base units; 0 for none. */
  reorderLevel: number;
  supplier: string;
  active: boolean;
};

export function isMaterialUnit(value: unknown): value is MaterialUnit {
  return typeof value === 'string' && (MATERIAL_UNITS as readonly string[]).includes(value);
}

export function parseMaterial(id: string, raw: unknown): Material {
  const data = isRecord(raw) ? raw : {};
  const unit = data.unit;
  return {
    id,
    code: readText(data, 'code'),
    name: readText(data, 'name'),
    unit: isMaterialUnit(unit) ? unit : 'pcs',
    cost: readInt(data, 'cost'),
    reorderLevel: readInt(data, 'reorderLevel'),
    supplier: readText(data, 'supplier'),
    active: readBool(data, 'active', true),
  };
}

/**
 * Reads a typed quantity in the display unit ("2.5") as base units (2500).
 * Null when empty, not a plain number, too precise for the unit or too large.
 */
export function parseMaterialQty(text: string, unit: MaterialUnit): number | null {
  const match = /^(\d{0,10})(?:\.(\d{0,3}))?$/.exec(text.trim());
  if (!match) return null;
  const [, whole = '', fraction = ''] = match;
  if (whole === '' && fraction === '') return null;
  const factor = UNIT_FACTOR[unit];
  if (factor === 1 && /[1-9]/.test(fraction)) return null;
  const base = Number(whole || '0') * factor + (factor === 1 ? 0 : Number(fraction.padEnd(3, '0')));
  return Number.isSafeInteger(base) && base <= MAX_MATERIAL_QTY ? base : null;
}

/** Base units as a display number without a unit: 2500 g -> "2.5". */
export function materialQtyToText(base: number, unit: MaterialUnit): string {
  const factor = UNIT_FACTOR[unit];
  const sign = base < 0 ? '-' : '';
  const absolute = Math.abs(base);
  const whole = Math.trunc(absolute / factor);
  const fraction =
    factor === 1
      ? ''
      : String(absolute % factor)
          .padStart(3, '0')
          .replace(/0+$/, '');
  return `${sign}${whole}${fraction ? `.${fraction}` : ''}`;
}

export function formatMaterialQty(base: number, unit: MaterialUnit): string {
  return `${materialQtyToText(base, unit)} ${unit === 'l' ? 'L' : unit}`;
}

/** Cents for a quantity at a cost per display unit, rounded half up, without float error. */
export function materialValue(base: number, costCents: number, unit: MaterialUnit): number {
  const factor = BigInt(UNIT_FACTOR[unit]);
  const total = BigInt(Math.abs(base)) * BigInt(costCents);
  const value = Number((total * 2n + factor) / (factor * 2n));
  if (!Number.isSafeInteger(value)) throw new RangeError('Value is too large');
  return base < 0 ? -value : value;
}

// ------------------------------------------------------------------ the form

export const materialSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9._/-]{0,29}$/, { error: 'materials.error.code' }),
  name: z
    .string()
    .trim()
    .min(1, { error: 'materials.error.required' })
    .max(120, { error: 'materials.error.tooLong' }),
  unit: z.enum(MATERIAL_UNITS),
  cost: z
    .number({ error: 'materials.error.cost' })
    .int({ error: 'materials.error.cost' })
    .min(0, { error: 'materials.error.cost' })
    .max(MAX_PRICE_CENTS, { error: 'materials.error.cost' }),
  reorderLevel: z
    .number({ error: 'materials.error.quantity' })
    .int({ error: 'materials.error.quantity' })
    .min(0, { error: 'materials.error.quantity' })
    .max(MAX_MATERIAL_QTY, { error: 'materials.error.quantity' }),
  supplier: z.string().trim().max(120, { error: 'materials.error.tooLong' }),
  active: z.boolean(),
});

export type MaterialValues = z.infer<typeof materialSchema>;

export function toMaterialValues(material: Material | null): MaterialValues {
  return material
    ? {
        code: material.code,
        name: material.name,
        unit: material.unit,
        cost: material.cost,
        reorderLevel: material.reorderLevel,
        supplier: material.supplier,
        active: material.active,
      }
    : {
        code: '',
        name: '',
        unit: 'kg',
        cost: 0,
        reorderLevel: 0,
        supplier: '',
        active: true,
      };
}

// ------------------------------------------------------------------- movements

export const MATERIAL_MOVE_KINDS = [
  'receive',
  'use',
  'waste',
  'opening',
  'increase',
  'decrease',
] as const;

/** Production and purchase kinds are written by their own callables, never posted by hand. */
export type MaterialHistoryKind =
  MaterialMoveKind | 'production' | 'purchase' | 'purchase_cancel';
export type MaterialMoveKind = (typeof MATERIAL_MOVE_KINDS)[number];

const INCOMING: readonly MaterialMoveKind[] = ['receive', 'opening', 'increase'];

export function isIncoming(kind: MaterialMoveKind): boolean {
  return INCOMING.includes(kind);
}

/** Receiving and using speak for themselves; everything else needs a reason. */
export function needsNote(kind: MaterialMoveKind): boolean {
  return kind !== 'receive' && kind !== 'use';
}

export type MaterialBalance = { id: string; materialId: string; storeId: string; qty: number };

export function parseMaterialBalance(id: string, raw: unknown): MaterialBalance {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    materialId: readText(data, 'materialId'),
    storeId: readText(data, 'storeId'),
    qty: readInt(data, 'qty'),
  };
}

export type MaterialRow = Material & { qty: number; value: number; low: boolean };

/**
 * One row per material with what is on hand in `storeId`, or in all stores when
 * it is empty. Inactive materials stay listed, so they can be turned on again.
 */
export function buildMaterialRows(
  materials: readonly Material[],
  balances: readonly MaterialBalance[],
  storeId: string,
): MaterialRow[] {
  const onHand = new Map<string, number>();
  for (const balance of balances) {
    if (storeId !== '' && balance.storeId !== storeId) continue;
    onHand.set(balance.materialId, (onHand.get(balance.materialId) ?? 0) + balance.qty);
  }
  return materials.map((material) => {
    const qty = onHand.get(material.id) ?? 0;
    return {
      ...material,
      qty,
      value: materialValue(qty, material.cost, material.unit),
      // The reorder level is for the company as a whole, so one store is never "low".
      low:
        storeId === '' &&
        material.active &&
        material.reorderLevel > 0 &&
        qty <= material.reorderLevel,
    };
  });
}
