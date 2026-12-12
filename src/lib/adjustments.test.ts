import { describe, expect, it } from 'vitest';
import {
  adjustmentFormSchema,
  emptyAdjustmentForm,
  signedAmount,
  toAdjustmentWrite,
} from './adjustments';

const valid = { ...emptyAdjustmentForm('2026-12-12'), amount: 5000, reason: 'Counted again' };

describe('adjustment form', () => {
  it('accepts a correction with a reason', () => {
    expect(adjustmentFormSchema.safeParse(valid).success).toBe(true);
  });

  it('needs a reason, a positive whole amount and a date', () => {
    expect(adjustmentFormSchema.safeParse({ ...valid, reason: '   ' }).success).toBe(false);
    expect(adjustmentFormSchema.safeParse({ ...valid, amount: 0 }).success).toBe(false);
    expect(adjustmentFormSchema.safeParse({ ...valid, amount: 1.5 }).success).toBe(false);
    expect(adjustmentFormSchema.safeParse({ ...valid, date: '12/12/2026' }).success).toBe(false);
  });

  it('allows a write-off only as a decrease', () => {
    expect(adjustmentFormSchema.safeParse({ ...valid, type: 'write_off' }).success).toBe(false);
    expect(
      adjustmentFormSchema.safeParse({ ...valid, type: 'write_off', direction: 'decrease' }).success,
    ).toBe(true);
  });
});

describe('adjustment document', () => {
  it('signs the amount by direction', () => {
    expect(signedAmount({ direction: 'increase', amount: 70 })).toBe(70);
    expect(signedAmount({ direction: 'decrease', amount: 70 })).toBe(-70);
  });

  it('names the customer and its distributor', () => {
    expect(
      toAdjustmentWrite(valid, { partyType: 'customer', partyId: 'c1', distributorId: 'd1' }),
    ).toMatchObject({ partyType: 'customer', partyId: 'c1', customerId: 'c1', distributorId: 'd1' });
  });

  it('uses the distributor as party and distributor', () => {
    const write = toAdjustmentWrite(
      { ...valid, direction: 'decrease' },
      { partyType: 'distributor', partyId: 'd2', distributorId: 'ignored' },
    );
    expect(write).toMatchObject({ partyId: 'd2', distributorId: 'd2', amount: -5000 });
    expect('customerId' in write).toBe(false);
  });
});
