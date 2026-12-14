import { z } from 'zod';
import { SAFE_ID } from '../finance/model';
import { MAX_CASH } from './plan';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const bankDepositSchema = z.object({
  /** Cents taken to the bank. */
  amount: z.number().int().min(1).max(MAX_CASH),
  bank: z.string().trim().min(1).max(80),
  date: z.string().regex(DATE),
  reference: z.string().trim().max(60).default(''),
  /** Chosen by the client once per deposit, so a retry is the same deposit. */
  requestId: z.string().regex(SAFE_ID),
});

export const closeDaySchema = z.object({
  date: z.string().regex(DATE),
  /** The cash actually counted, in cents. */
  counted: z.number().int().min(0).max(MAX_CASH),
});
