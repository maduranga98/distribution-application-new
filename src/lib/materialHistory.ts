import { isRecord, readDate, readInt, readText } from './readers';
import { MATERIAL_MOVE_KINDS, type MaterialHistoryKind } from './materials';

/** Written by their own callables, not by postMaterialMovement. */
const FUNCTION_KINDS = ['production', 'purchase', 'purchase_cancel'] as const;

export type MaterialMovement = {
  id: string;
  kind: MaterialHistoryKind;
  materialId: string;
  storeId: string;
  /** Signed, in base units. */
  delta: number;
  supplier: string;
  note: string;
  createdByName: string;
  createdAt: Date | null;
};

export function parseMaterialMovement(id: string, raw: unknown): MaterialMovement {
  const data = isRecord(raw) ? raw : {};
  const kind =
    FUNCTION_KINDS.find((value) => value === data.kind) ??
    MATERIAL_MOVE_KINDS.find((value) => value === data.kind) ??
    'increase';
  return {
    id,
    kind,
    materialId: readText(data, 'materialId'),
    storeId: readText(data, 'storeId'),
    delta: readInt(data, 'delta'),
    supplier: readText(data, 'supplier'),
    note: readText(data, 'note'),
    createdByName: readText(data, 'createdByName'),
    createdAt: readDate(data, 'createdAt'),
  };
}
