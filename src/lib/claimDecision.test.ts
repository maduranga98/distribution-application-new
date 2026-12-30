import { describe, expect, it } from 'vitest';
import { decisionDrafts, decisionInput, draftFor } from './claimDecision';
import { defaultClaimCredit, maxClaimCredit, paidValue, type ClaimPricing } from './claimValue';
import type { ClaimLine } from './marketReturns';

const price: ClaimPricing = {
  companyPrice: 10_000,
  vatApplicable: true,
  tradeDiscountPercent: 10,
  vatRate: 18,
};
const line: ClaimLine = {
  returnId: 'r1',
  productId: 'p1',
  qty: 4,
  reason: 'expired',
  batchNo: '',
  unitCost: 7_000,
  claimValue: 28_000,
  approvedQty: null,
  approvedValue: null,
};
const pricing = () => price;

describe('claim value', () => {
  it('is what the distributor paid: company price less discount plus VAT', () => {
    expect(paidValue(4, price)).toBe(42_480);
    expect(paidValue(4, { ...price, vatApplicable: false })).toBe(36_000);
  });

  it('falls back to the claimed cost without a company price', () => {
    const none = { ...price, companyPrice: 0 };
    expect(defaultClaimCredit(4, 7_000, none)).toBe(28_000);
    expect(maxClaimCredit(4, 7_000, none)).toBe(28_000);
  });
});

describe('decision form', () => {
  it('starts with everything approved and needs no note', () => {
    const result = decisionInput([line], decisionDrafts([line], pricing), '', pricing);
    expect(result).toEqual({ ok: true, lines: [{ index: 0, approvedQty: 4, credit: 42_480 }] });
  });

  it('needs a note for a part approval', () => {
    const drafts = [draftFor(line, 1, price)];
    expect(decisionInput([line], drafts, ' ', pricing)).toEqual({
      ok: false,
      error: 'marketReturns.error.noteRequired',
    });
    expect(decisionInput([line], drafts, 'Three were sellable', pricing).ok).toBe(true);
  });

  it('refuses more units or more money than the goods', () => {
    expect(decisionInput([line], [draftFor(line, 5, price)], 'x', pricing)).toEqual({
      ok: false,
      error: 'marketReturns.error.badQuantity',
    });
    expect(decisionInput([line], [{ qtyText: '4', qty: 4, credit: 42_481 }], 'x', pricing)).toEqual(
      { ok: false, error: 'marketReturns.error.badClaimCredit' },
    );
  });
});
