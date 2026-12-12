import { z } from 'zod';
import { MAX_REASON_LENGTH } from './model';

/** The envelope of every GRN callable. Business rules (stock, status) are checked in the handlers. */
const grnId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/, 'Choose a GRN.');

export const sendGrnSchema = z.object({ grnId });

export const cancelGrnSchema = z.object({
  grnId,
  reason: z.string().trim().max(MAX_REASON_LENGTH, 'The reason is too long.').default(''),
});

export const rejectGrnSchema = z.object({
  grnId,
  reason: z
    .string()
    .trim()
    .min(1, 'A reason is required.')
    .max(MAX_REASON_LENGTH, 'The reason is too long.'),
});

/**
 * `lines` holds what the distributor counted. Each field is checked in detail
 * by checkReceipt (it reports every problem at once), so only the shape and
 * the size of the list are fixed here.
 */
export const approveGrnSchema = z.object({
  grnId,
  lines: z
    .array(
      z.object({
        productId: z.unknown(),
        qtyReceived: z.unknown(),
        reason: z.unknown().optional(),
        shortageAction: z.unknown().optional(),
      }),
    )
    .max(50, 'Too many lines.')
    .default([]),
});
