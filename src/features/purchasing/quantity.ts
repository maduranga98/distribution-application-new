import { formatMaterialQty, type MaterialUnit } from '../../lib/materials';
import type { ItemKind } from '../../lib/purchasing';
import { unitLabel, type BaseUnit } from '../../lib/units';

/** A line's quantity with its unit: "12.5 kg" for a material, "48 pcs" for a product. */
export function formatLineQty(kind: ItemKind, qty: number, unit: string): string {
  return kind === 'material'
    ? formatMaterialQty(qty, unit as MaterialUnit)
    : `${qty} ${unitLabel(unit as BaseUnit)}`;
}

export function lineUnitLabel(kind: ItemKind, unit: string): string {
  return kind === 'material' ? (unit === 'l' ? 'L' : unit) : unitLabel(unit as BaseUnit);
}
