import { describe, expect, it } from 'vitest';
import { ADJUSTMENT_TYPES, isAdjustmentType, readAdjustment } from './model';

const note = (amount: number) => ({
  type: 'credit_note',
  partyType: 'customer',
  partyId: 'c1',
  customerId: 'c1',
  distributorId: 'd1',
  amount,
  reason: 'Market return MR-RVK-000001',
});

describe('credit_note adjustments', () => {
  it('is a known adjustment type', () => {
    expect(ADJUSTMENT_TYPES).toContain('credit_note');
    expect(isAdjustmentType('credit_note')).toBe(true);
  });

  it('is accepted with a negative amount, so it lowers what the shop owes', () => {
    const result = readAdjustment(note(-70000));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.facts).toMatchObject({ type: 'credit_note', amount: -70000 });
  });

  it('is refused with a positive or zero amount', () => {
    expect(readAdjustment(note(70000))).toMatchObject({ ok: false, reason: 'invalid_amount' });
    expect(readAdjustment(note(0))).toMatchObject({ ok: false, reason: 'invalid_amount' });
  });

  it('works against a distributor too (the company credit note)', () => {
    const result = readAdjustment({
      type: 'credit_note',
      partyType: 'distributor',
      partyId: 'd1',
      distributorId: 'd1',
      amount: -500,
      reason: 'Claim CL-000001',
    });
    expect(result.ok).toBe(true);
  });
});
