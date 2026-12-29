/**
 * Price costing: what one unit of a product costs the company to make or pack,
 * and the selling price that gives the wanted profit.
 *
 * Raw materials come from the product's recipe (the same one production uses),
 * with their costs read live, so a new purchase price flows through. A costing
 * adds the wastage, packing, labour and other costs and the profit.
 * Money is integer LKR cents, material quantities are base units (g, ml, mm or
 * pieces) and percentages are basis points. Costs and prices exclude VAT.
 */

import { z } from 'zod';
import type { CompanyMode } from './access';
import { materialValue, MAX_MATERIAL_QTY, type Material, type MaterialUnit } from './materials';
import { percentOf } from './money';
import { MAX_PRICE_CENTS } from './pricing';
import { isRecord, readDate, readInt, readText } from './readers';
import { MAX_QUANTITY } from './units';

export const COST_KINDS = ['packing', 'labour', 'other'] as const;
export type CostKind = (typeof COST_KINDS)[number];

export const MAX_COST_LINES = 30;
export const MAX_WASTAGE_BP = 9_000;
export const MAX_MARKUP_BP = 100_000;

const WHOLE_BP = 10_000;

const amount = (error: string) =>
  z.number({ error }).int({ error }).min(0, { error }).max(MAX_PRICE_CENTS, { error });

export const costingSchema = z.object({
  /** Product units that the packing, labour and other costs below pay for. */
  extrasQty: z
    .number({ error: 'costing.error.output' })
    .int({ error: 'costing.error.output' })
    .min(1, { error: 'costing.error.output' })
    .max(MAX_QUANTITY, { error: 'costing.error.output' }),
  extras: z
    .array(
      z.object({
        kind: z.enum(COST_KINDS),
        label: z
          .string()
          .trim()
          .min(1, { error: 'costing.error.label' })
          .max(60, { error: 'costing.error.label' }),
        amount: amount('costing.error.amount'),
      }),
    )
    .max(MAX_COST_LINES),
  wastageBp: z
    .number({ error: 'costing.error.wastage' })
    .int({ error: 'costing.error.wastage' })
    .min(0, { error: 'costing.error.wastage' })
    .max(MAX_WASTAGE_BP, { error: 'costing.error.wastage' }),
  markupBp: z
    .number({ error: 'costing.error.markup' })
    .int({ error: 'costing.error.markup' })
    .min(0, { error: 'costing.error.markup' })
    .max(MAX_MARKUP_BP, { error: 'costing.error.markup' }),
});

export type CostingValues = z.infer<typeof costingSchema>;

/** A stored costing; its document id is the product id. */
export type Costing = CostingValues & { id: string; updatedAt: Date | null };

/** The part of a product's recipe that costing needs. */
export type CostingRecipe = {
  /** Product units one batch makes. */
  outputQty: number;
  lines: readonly { materialId: string; qty: number }[];
};

/** A new costing; its other costs start out per recipe batch. */
export function emptyCostingValues(outputQty = 1): CostingValues {
  return { extrasQty: outputQty, extras: [], wastageBp: 0, markupBp: 2_500 };
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function isCostKind(value: unknown): value is CostKind {
  return typeof value === 'string' && (COST_KINDS as readonly string[]).includes(value);
}

/** Reads a costing document tolerantly; missing fields take safe defaults. */
export function parseCosting(id: string, raw: unknown): Costing {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    extrasQty: Math.max(1, readInt(data, 'extrasQty', 1)),
    extras: records(data.extras).map((line) => ({
      kind: isCostKind(line.kind) ? line.kind : 'other',
      label: readText(line, 'label'),
      amount: readInt(line, 'amount'),
    })),
    wastageBp: readInt(data, 'wastageBp'),
    markupBp: readInt(data, 'markupBp'),
    updatedAt: readDate(data, 'updatedAt'),
  };
}

export function toCostingValues(costing: Costing | null, outputQty = 1): CostingValues {
  return costing
    ? {
        extrasQty: costing.extrasQty,
        extras: costing.extras.map((line) => ({ ...line })),
        wastageBp: costing.wastageBp,
        markupBp: costing.markupBp,
      }
    : emptyCostingValues(outputQty);
}

export type MaterialLine = {
  materialId: string;
  name: string;
  unit: MaterialUnit;
  qty: number;
  value: number;
  /** The material record no longer exists, so its cost is unknown. */
  missing: boolean;
};

export type CostBreakdown = {
  lines: MaterialLine[];
  /** Raw materials and their wastage for one recipe batch. */
  materials: number;
  wastage: number;
  /** Product units one recipe batch makes; 0 without a recipe. */
  outputQty: number;
  extras: Record<CostKind, number>;
  extrasTotal: number;
  /** Cost of one unit, rounded half up. */
  unit: number;
  /** Unit cost plus the profit percentage. */
  suggestedPrice: number;
  /** False when a material is missing or a figure is out of range: do not use the price. */
  complete: boolean;
};

const whole = (value: number, max: number): number =>
  Number.isSafeInteger(value) && value > 0 ? Math.min(value, max) : 0;

/** `a / b + c / d` rounded half up to whole cents, without float error. */
function addRatios(a: number, b: number, c: number, d: number): number {
  const numerator = BigInt(a) * BigInt(d) + BigInt(c) * BigInt(b);
  const divisor = BigInt(b) * BigInt(d);
  return Number((numerator * 2n + divisor) / (divisor * 2n));
}

/**
 * Works out a costing. It accepts a half-typed form (empty or invalid numbers
 * count as zero), so the figures can update while the user types. `recipe` is
 * null for a product that has none.
 */
export function computeCosting(
  values: CostingValues,
  recipe: CostingRecipe | null,
  materials: ReadonlyMap<string, Material>,
): CostBreakdown {
  let complete = true;
  const lines = (recipe?.lines ?? []).map((line): MaterialLine => {
    const material = materials.get(line.materialId);
    const qty = whole(line.qty, MAX_MATERIAL_QTY);
    let value = 0;
    if (material) {
      try {
        value = materialValue(qty, material.cost, material.unit);
      } catch {
        complete = false;
      }
    } else {
      complete = false;
    }
    return {
      materialId: line.materialId,
      name: material?.name ?? '',
      unit: material?.unit ?? 'pcs',
      qty,
      value,
      missing: !material,
    };
  });

  const extras: Record<CostKind, number> = { packing: 0, labour: 0, other: 0 };
  for (const line of values.extras) extras[line.kind] += whole(line.amount, MAX_PRICE_CENTS);

  const materialsTotal = lines.reduce((sum, line) => sum + line.value, 0);
  const extrasTotal = extras.packing + extras.labour + extras.other;
  const outputQty = recipe ? Math.max(1, whole(recipe.outputQty, MAX_QUANTITY)) : 0;
  const result = {
    lines,
    materials: materialsTotal,
    wastage: 0,
    outputQty,
    extras,
    extrasTotal,
    unit: 0,
    suggestedPrice: 0,
  };
  // Past this the percentage math would leave the safe integer range.
  if (!Number.isSafeInteger(materialsTotal * MAX_MARKUP_BP)) {
    return { ...result, materials: 0, complete: false };
  }
  const wastage = percentOf(materialsTotal, whole(values.wastageBp, MAX_WASTAGE_BP));
  const unit = addRatios(
    materialsTotal + wastage,
    Math.max(1, outputQty),
    extrasTotal,
    Math.max(1, whole(values.extrasQty, MAX_QUANTITY)),
  );
  if (unit > MAX_PRICE_CENTS) {
    return { ...result, wastage, unit, complete: false };
  }
  const suggestedPrice = percentOf(unit, WHOLE_BP + whole(values.markupBp, MAX_MARKUP_BP));
  if (suggestedPrice > MAX_PRICE_CENTS) complete = false;

  return { ...result, wastage, unit, suggestedPrice, complete };
}

/** Profit as a share of the selling price, in basis points; null without a price. */
export function marginBp(price: number, cost: number): number | null {
  return price > 0 ? Math.round(((price - cost) * WHOLE_BP) / price) : null;
}

/**
 * The product price the company itself sells at: to distributors, or, in direct
 * mode, to shops.
 */
export function sellingPriceField(mode: CompanyMode): 'companyPrice' | 'distributorPrice' {
  return mode === 'direct' ? 'distributorPrice' : 'companyPrice';
}
