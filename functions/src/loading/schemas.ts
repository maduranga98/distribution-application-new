import { z } from 'zod';
import { MAX_REASON_LENGTH } from './model';

/** The envelope of every loading callable. Business rules (stock, status) are checked in the handlers. */
const loadingId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/, 'Choose a loading.');

export const postLoadingSchema = z.object({ loadingId });

export const cancelLoadingSchema = z.object({
  loadingId,
  reason: z
    .string()
    .trim()
    .min(1, 'A reason is required.')
    .max(MAX_REASON_LENGTH, 'The reason is too long.'),
});
