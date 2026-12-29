/**
 * Recipes and production. A recipe says which raw materials one batch of a
 * product uses; recording production takes them out of raw material stock.
 *
 * recipes/{productId}. `outputQty` is what a batch makes, in the product's base
 * units; each line's `qty` is what it uses, in the material's base units.
 */

import { materialValue, type Material } from './materials';
import { isRecord, readDate, readInt, readText } from './readers';
import { MAX_QUANTITY } from './units';

export const MAX_RECIPE_LINES = 50;

export type RecipeLine = { materialId: string; qty: number };

export type Recipe = {
  /** The product's id. */
  id: string;
  productId: string;
  outputQty: number;
  lines: RecipeLine[];
};

export function parseRecipe(id: string, raw: unknown): Recipe {
  const data = isRecord(raw) ? raw : {};
  const lines = Array.isArray(data.lines) ? data.lines : [];
  return {
    id,
    productId: id,
    outputQty: readInt(data, 'outputQty'),
    lines: lines.filter(isRecord).map((line) => ({
      materialId: readText(line, 'materialId'),
      qty: readInt(line, 'qty'),
    })),
  };
}

export type Requirement = {
  materialId: string;
  /** Base units needed for the quantity made, rounded up. */
  qty: number;
  onHand: number;
  short: boolean;
};

/** What making `made` base units of the product takes. Mirrors the recordProduction callable. */
export function requirements(
  recipe: Recipe,
  made: number,
  onHand: ReadonlyMap<string, number>,
): Requirement[] {
  if (recipe.outputQty < 1 || made < 1 || made > MAX_QUANTITY) return [];
  const output = BigInt(recipe.outputQty);
  return recipe.lines.map((line) => {
    const qty = Number((BigInt(line.qty) * BigInt(made) + output - 1n) / output);
    const have = onHand.get(line.materialId) ?? 0;
    return { materialId: line.materialId, qty, onHand: have, short: qty > have };
  });
}

/** Raw material cost in cents of the given quantities, at current costs. */
export function materialsCost(
  used: readonly { materialId: string; qty: number }[],
  materials: ReadonlyMap<string, Material>,
): number {
  return used.reduce((sum, line) => {
    const material = materials.get(line.materialId);
    return material ? sum + materialValue(line.qty, material.cost, material.unit) : sum;
  }, 0);
}

export type Production = {
  id: string;
  productId: string;
  storeId: string;
  /** Product base units made. */
  qty: number;
  /** Raw material cost in cents when it was made. */
  materialCost: number;
  note: string;
  createdByName: string;
  createdAt: Date | null;
};

export function parseProduction(id: string, raw: unknown): Production {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    productId: readText(data, 'productId'),
    storeId: readText(data, 'storeId'),
    qty: readInt(data, 'qty'),
    materialCost: readInt(data, 'materialCost'),
    note: readText(data, 'note'),
    createdByName: readText(data, 'createdByName'),
    createdAt: readDate(data, 'createdAt'),
  };
}
