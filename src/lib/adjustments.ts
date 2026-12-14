/**
 * The owner's manual balance adjustment: a signed amount against a customer or
 * a distributor, with a type and a mandatory reason. The sign is chosen with a
 * direction so nobody types a minus sign; a write-off can only lower a balance.
 * The balance itself is changed by a Cloud Function when the document is created.
 */

import { z } from 'zod';
import { isDateString } from './dates';
import { type AdjustmentType, type PartyType } from './financeSources';
import type { MessageKey } from './i18n';

/** The types a person may post by hand. credit_note is written only by functions. */
export const ADJUSTMENT_TYPES = ['opening', 'correction', 'write_off'] as const;

export const ADJUSTMENT_DIRECTIONS = ['increase', 'decrease'] as const;
export type AdjustmentDirection = (typeof ADJUSTMENT_DIRECTIONS)[number];

export const MAX_ADJUSTMENT_CENTS = 100_000_000_000;
export const MAX_ADJUSTMENT_REASON = 200;

export const ADJUSTMENT_TYPE_KEYS: Record<AdjustmentType, MessageKey> = {
  opening: 'adjust.type.opening',
  correction: 'adjust.type.correction',
  write_off: 'adjust.type.write_off',
  credit_note: 'adjust.type.creditNote',
};

export const adjustmentFormSchema = z
  .object({
    type: z.enum(ADJUSTMENT_TYPES, { error: 'adjust.error.type' }),
    direction: z.enum(ADJUSTMENT_DIRECTIONS, { error: 'adjust.error.direction' }),
    /** Integer cents, always positive; the direction gives the sign. */
    amount: z
      .number({ error: 'adjust.error.amount' })
      .int({ error: 'adjust.error.amount' })
      .min(1, { error: 'adjust.error.amount' })
      .max(MAX_ADJUSTMENT_CENTS, { error: 'adjust.error.amount' }),
    date: z.string().refine(isDateString, { error: 'adjust.error.date' }),
    reason: z
      .string({ error: 'adjust.error.reason' })
      .trim()
      .min(1, { error: 'adjust.error.reason' })
      .max(MAX_ADJUSTMENT_REASON, { error: 'adjust.error.reasonLong' }),
  })
  .superRefine((values, context) => {
    if (values.type === 'write_off' && values.direction !== 'decrease') {
      context.addIssue({
        code: 'custom',
        path: ['direction'],
        message: 'adjust.error.writeOffDirection',
      });
    }
  });

export type AdjustmentFormValues = z.infer<typeof adjustmentFormSchema>;

export function emptyAdjustmentForm(today: string): AdjustmentFormValues {
  return { type: 'correction', direction: 'increase', amount: 0, date: today, reason: '' };
}

/** The fields the rules allow (the author and time are added when it is saved). */
export type AdjustmentWrite = {
  type: AdjustmentType;
  partyType: PartyType;
  partyId: string;
  customerId?: string;
  distributorId: string;
  amount: number;
  date: string;
  reason: string;
};

export function signedAmount(values: Pick<AdjustmentFormValues, 'direction' | 'amount'>): number {
  return values.direction === 'decrease' ? -values.amount : values.amount;
}

/**
 * The document to create. A customer adjustment names the customer and the
 * distributor it belongs to; a distributor adjustment names the distributor as
 * both the party and its distributor.
 */
export function toAdjustmentWrite(
  values: AdjustmentFormValues,
  party: { partyType: PartyType; partyId: string; distributorId: string },
): AdjustmentWrite {
  const base = {
    type: values.type,
    partyType: party.partyType,
    partyId: party.partyId,
    distributorId: party.partyType === 'distributor' ? party.partyId : party.distributorId,
    amount: signedAmount(values),
    date: values.date,
    reason: values.reason,
  };
  return party.partyType === 'customer' ? { ...base, customerId: party.partyId } : base;
}
