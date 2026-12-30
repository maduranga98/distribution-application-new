import { z } from 'zod';
import { MAX_CENTS, MAX_CLAIM_RETURNS, MAX_NOTE_LENGTH, MAX_RETURN_LINES, OUTCOMES } from './model';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/, 'Choose a record.');
const index = z
  .number()
  .int()
  .min(0)
  .max(MAX_RETURN_LINES - 1);

/** { returnId, lines? } lines lists only the short ones; others are received in full. */
export const receiveSchema = z.object({
  returnId: id,
  lines: z
    .array(z.object({ index, receivedQty: z.number().int().min(0).max(1_000_000_000) }))
    .max(MAX_RETURN_LINES)
    .default([]),
});

export const inspectSchema = z.object({
  returnId: id,
  lines: z
    .array(
      z.object({
        index,
        outcome: z.enum(OUTCOMES),
        creditAmount: z.number().int().min(0).max(MAX_CENTS).optional(),
        photoPath: z.string().max(300).optional(),
      }),
    )
    .max(MAX_RETURN_LINES),
});

/** Most lines one decision may carry. */
export const MAX_DECISION_LINES = 1000;

/** { claimId, lines: [{ index, approvedQty, credit }], note } one entry per claim line. */
export const decideClaimSchema = z.object({
  claimId: id,
  lines: z
    .array(
      z.object({
        index: z
          .number()
          .int()
          .min(0)
          .max(MAX_DECISION_LINES - 1),
        approvedQty: z.number().int().min(0).max(1_000_000_000),
        credit: z.number().int().min(0).max(MAX_CENTS),
      }),
    )
    .min(1)
    .max(MAX_DECISION_LINES),
  note: z.string().trim().max(MAX_NOTE_LENGTH).default(''),
});

export const submitClaimSchema = z.object({
  returnIds: z.array(id).min(1).max(MAX_CLAIM_RETURNS),
  note: z.string().trim().max(MAX_NOTE_LENGTH).default(''),
});
