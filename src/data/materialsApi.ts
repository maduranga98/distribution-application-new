import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import type { MaterialMoveKind } from '../lib/materials';

export type MaterialMoveInput = {
  requestId: string;
  kind: MaterialMoveKind;
  storeId: string;
  materialId: string;
  /** In base units. */
  qty: number;
  unitCost: number | null;
  supplier: string;
  note: string;
};

const postCall = httpsCallable<MaterialMoveInput, { movementId: string; qty: number }>(
  functions,
  'postMaterialMovement',
);

export async function postMaterialMovement(input: MaterialMoveInput) {
  return (await postCall(input)).data;
}

export type ProductionInput = {
  requestId: string;
  productId: string;
  storeId: string;
  /** Product base units made. */
  qty: number;
  note: string;
};

const productionCall = httpsCallable<ProductionInput, { productionId: string }>(
  functions,
  'recordProduction',
);

export async function recordProduction(input: ProductionInput) {
  return (await productionCall(input)).data;
}
