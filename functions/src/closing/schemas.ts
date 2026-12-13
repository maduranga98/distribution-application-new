import { z } from 'zod';
import {
  MAX_CENTS,
  MAX_CHEQUE_COUNT,
  MAX_CLOSING_LINES,
  MAX_NOTE_LENGTH,
  RESOLUTIONS,
} from './model';
import { MAX_QUANTITY } from '../stock/limits';

/** The envelope of every closing callable. Business rules are checked in the handlers. */
const id = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/, 'Choose a record.');

const note = z.string().trim().max(MAX_NOTE_LENGTH, 'The note is too long.');

export const approveClosingSchema = z.object({ closingId: id, note: note.default('') });

export const rejectClosingSchema = z.object({
  closingId: id,
  note: note.min(1, 'A note is required.'),
});

const cents = z.number().int().min(0).max(MAX_CENTS);

export const adjustClosingSchema = z.object({
  closingId: id,
  stock: z
    .array(
      z.object({
        productId: z.string().min(1).max(100),
        qty: z.number().int().min(0).max(MAX_QUANTITY),
      }),
    )
    .max(MAX_CLOSING_LINES, 'Too many lines.'),
  cash: cents,
  cheques: cents,
  chequeCount: z.number().int().min(0).max(MAX_CHEQUE_COUNT),
  note: note.min(1, 'A note is required.'),
});

export const resolveShortageSchema = z.object({
  shortageId: id,
  resolution: z.enum(RESOLUTIONS),
  note: note.default(''),
});
