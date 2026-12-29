/**
 * Purchase orders and what is received on them. Mirrors src/lib/purchasing.ts.
 * Money is integer cents; material quantities are base units, product
 * quantities product units.
 */
import { z } from 'zod';
import { isDateString } from '../closing/dates';
import { MAX_MATERIAL_QTY, MAX_MONEY_CENTS } from '../materials/limits';
import { MAX_QUANTITY } from '../stock/limits';

export const MAX_PURCHASE_LINES = 50;
/** Largest amount of one company entry; the same bound is in firestore.rules. */
export const MAX_BILL_CENTS = 100_000_000_000;

const id = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);
const date = z.string().refine(isDateString, { message: 'Choose a valid date.' });
const note = z.string().trim().max(300).default('');

const orderLine = z
  .object({
    kind: z.enum(['material', 'product']),
    itemId: id,
    qty: z.number().int().min(1).max(MAX_MATERIAL_QTY),
    unitPrice: z.number().int().min(0).max(MAX_MONEY_CENTS),
  })
  .refine((line) => line.kind === 'material' || line.qty <= MAX_QUANTITY, {
    path: ['qty'],
    message: 'The quantity is too large.',
  });

export const orderSchema = z.object({
  /** Made by the client, so a retried call saves the order once. */
  orderId: id,
  supplierId: id,
  date,
  expectedDate: z.union([z.literal(''), date]).default(''),
  addVat: z.boolean(),
  note,
  lines: z
    .array(orderLine)
    .min(1)
    .max(MAX_PURCHASE_LINES)
    .refine(
      (lines) => new Set(lines.map((line) => `${line.kind}_${line.itemId}`)).size === lines.length,
      { message: 'Each item may be on the order once.' },
    ),
});

export const closeSchema = z.object({ orderId: id });

export const receiveSchema = z.object({
  /** Made by the client, so a retried call receives once. */
  requestId: id,
  orderId: id,
  storeId: id,
  date,
  supplierRef: z.string().trim().max(60).default(''),
  note,
  /** By position on the order. */
  lines: z
    .array(
      z.object({
        index: z
          .number()
          .int()
          .min(0)
          .max(MAX_PURCHASE_LINES - 1),
        qty: z.number().int().min(1).max(MAX_MATERIAL_QTY),
      }),
    )
    .min(1)
    .max(MAX_PURCHASE_LINES)
    .refine((lines) => new Set(lines.map((line) => line.index)).size === lines.length, {
      message: 'Each line may be received once.',
    }),
});

export const cancelSchema = z.object({
  receiptId: id,
  reason: z.string().trim().min(1, 'Write a reason.').max(300),
});

export type StoredLine = {
  kind: 'material' | 'product';
  itemId: string;
  name: string;
  unit: string;
  qty: number;
  receivedQty: number;
  unitPrice: number;
};

export function billEntryId(receiptId: string): string {
  return `pur_${receiptId}`;
}

/** Cents for a line, rounded half up. A material is priced per kg, litre, metre or piece. */
export function lineAmount(line: Pick<StoredLine, 'kind' | 'unit'>, qty: number, price: number) {
  const factor = line.kind === 'material' && line.unit !== 'pcs' ? 1000n : 1n;
  return Number((BigInt(qty) * BigInt(price) * 2n + factor) / (factor * 2n));
}

export function statusFor(lines: readonly StoredLine[]): 'open' | 'partial' | 'received' {
  if (lines.every((line) => line.receivedQty >= line.qty)) return 'received';
  return lines.some((line) => line.receivedQty > 0) ? 'partial' : 'open';
}

export const whole = (value: unknown): number =>
  typeof value === 'number' && Number.isSafeInteger(value) ? value : 0;

export const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export function storedLines(value: unknown): StoredLine[] {
  if (!Array.isArray(value)) return [];
  return (value as Record<string, unknown>[]).map((line) => ({
    kind: line.kind === 'product' ? 'product' : 'material',
    itemId: text(line.itemId),
    name: text(line.name),
    unit: text(line.unit),
    qty: whole(line.qty),
    receivedQty: whole(line.receivedQty),
    unitPrice: whole(line.unitPrice),
  }));
}
