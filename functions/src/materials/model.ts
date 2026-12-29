/**
 * Raw material movements. Mirrors the kinds in src/lib/materials.ts.
 * Quantities are whole base units (g, ml, mm or pieces); money is integer cents.
 */
import { z } from 'zod';
import { MAX_MONEY_CENTS, MAX_MATERIAL_QTY } from './limits';

export const MOVE_KINDS = ['receive', 'use', 'waste', 'opening', 'increase', 'decrease'] as const;
export type MoveKind = (typeof MOVE_KINDS)[number];

const INCOMING: readonly MoveKind[] = ['receive', 'opening', 'increase'];

export function signedQty(kind: MoveKind, qty: number): number {
  return INCOMING.includes(kind) ? qty : -qty;
}

const id = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);

export const moveSchema = z
  .object({
    /** Made by the client, so a retried call posts the movement once. */
    requestId: id,
    kind: z.enum(MOVE_KINDS),
    storeId: id,
    materialId: id,
    qty: z.number().int().min(1).max(MAX_MATERIAL_QTY),
    /** Cents per display unit paid; receive only, owner and manager only. */
    unitCost: z.number().int().min(0).max(MAX_MONEY_CENTS).nullable().default(null),
    supplier: z.string().trim().max(120).default(''),
    note: z.string().trim().max(300).default(''),
  })
  .refine((value) => value.note !== '' || value.kind === 'receive' || value.kind === 'use', {
    path: ['note'],
    message: 'Write a reason.',
  })
  .refine((value) => value.unitCost === null || value.kind === 'receive', {
    path: ['unitCost'],
    message: 'A price is recorded only when receiving.',
  });

export type MoveInput = z.infer<typeof moveSchema>;

export function materialBalanceId(storeId: string, materialId: string): string {
  return `${storeId}_${materialId}`;
}
