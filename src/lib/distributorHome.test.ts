import { describe, expect, it } from 'vitest';
import {
  cashToday,
  chequesDue,
  loadingBoard,
  monthProgress,
  returnsSummary,
  stockValueOf,
} from './distributorHome';
import type { MarketClaim, MarketReturn } from './marketReturns';
import { parseClaim, parseMarketReturn } from './marketReturns';
import { parsePayment, type Payment } from './payments';
import { parseTarget, type Target } from './targets';
import type { Vehicle } from './vehicles';

const vehicle = (id: string, active = true): Vehicle => ({
  id,
  registrationNo: id.toUpperCase(),
  type: 'lorry',
  capacityKg: 1000,
  distributorId: 'd1',
  repId: null,
  locationType: 'vehicle',
  locationId: id,
  active,
});
const loading = (vehicleId: string, status: 'draft' | 'posted' | 'cancelled') => ({
  vehicleId,
  status,
});

describe('monthProgress', () => {
  const targets: Target[] = [
    parseTarget('a', { repId: 'a', salesTarget: 600_000, collectionTarget: 400_000 }),
    parseTarget('b', { repId: 'b', salesTarget: 400_000, collectionTarget: 0 }),
  ];
  it('sets sales and collections against the sum of the rep targets', () => {
    const p = monthProgress(500_000, 100_000, targets);
    expect(p.salesTarget).toBe(1_000_000);
    expect(p.salesBp).toBe(5000);
    expect(p.collectionBp).toBe(2500);
    expect(p.repsWithTarget).toBe(2);
  });
  it("uses the distributor's own target over the reps' sum, figure by figure", () => {
    const own = parseTarget('dist_d1', { distributorId: 'd1', salesTarget: 2_000_000 });
    const rep = parseTarget('r', { repId: 'r', salesTarget: 600_000, collectionTarget: 400_000 });
    const p = monthProgress(500_000, 100_000, [own, rep]);
    expect(p.salesTarget).toBe(2_000_000);
    expect(p.collectionTarget).toBe(400_000);
    expect(p.repsWithTarget).toBe(1);
  });
  it('has no progress without targets', () => {
    expect(monthProgress(5, 5, []).salesBp).toBeNull();
  });
});

describe('loadingBoard', () => {
  it('splits active vehicles into loaded and not yet loaded, ignoring cancelled loadings', () => {
    const board = loadingBoard(
      [vehicle('v1'), vehicle('v2'), vehicle('v3'), vehicle('old', false)],
      [loading('v1', 'posted'), loading('v2', 'draft'), loading('v3', 'cancelled')],
    );
    expect(board.loaded.map((v) => v.id)).toEqual(['v1']);
    expect(board.notLoaded.map((v) => v.id)).toEqual(['v2', 'v3']);
    expect(board.drafts).toBe(1);
  });
});

describe('chequesDue', () => {
  const cheque = (over: Record<string, unknown>): Payment =>
    parsePayment('p', {
      type: 'customer',
      method: 'cheque',
      status: 'received',
      amount: 1000,
      ...over,
    });
  it('counts shop cheques in hand dated today and tomorrow only', () => {
    const due = chequesDue(
      [
        cheque({ chequeDate: '2026-12-14', amount: 5000 }),
        cheque({ chequeDate: '2026-12-14', amount: 2500 }),
        cheque({ chequeDate: '2026-12-15' }),
        cheque({ chequeDate: '2026-12-16' }),
        cheque({ chequeDate: '2026-12-14', status: 'bounced' }),
        cheque({ chequeDate: '2026-12-14', type: 'distributor' }),
        cheque({ chequeDate: '2026-12-14', method: 'cash' }),
      ],
      '2026-12-14',
    );
    expect(due).toEqual({
      today: { count: 2, amount: 7500 },
      tomorrow: { count: 1, amount: 1000 },
    });
  });
});

describe('returnsSummary', () => {
  const ret = (status: string, qty = 2): MarketReturn =>
    parseMarketReturn('r', {
      status,
      lines: [{ productId: 'p', qty, reason: 'damaged', unitCost: 500, unitPrice: 800 }],
    });
  const claim = (status: string, totalValue: number): MarketClaim =>
    parseClaim('c', { status, totalValue });
  it('counts open claims and the cost value still in the returns area', () => {
    const s = returnsSummary(
      [ret('collected'), ret('received', 3), ret('settled')],
      [claim('submitted', 7000), claim('approved', 9000), claim('submitted', 1000)],
    );
    expect(s.openClaims).toBe(2);
    expect(s.openClaimsValue).toBe(8000);
    expect(s.stuckValue).toBe(2 * 500 + 3 * 500);
    expect(s.waiting).toBe(2);
  });
});

describe('cashToday and stockValueOf', () => {
  it('adds the day to the opening cash', () => {
    expect(cashToday(10_000, [5000, -1500, 2000])).toEqual({
      opening: 10_000,
      cashIn: 7000,
      cashOut: 1500,
      closing: 15_500,
    });
  });
  it('values stock at cost and ignores negative or unknown-cost lines', () => {
    const costs = new Map([
      ['p1', 250],
      ['p2', 100],
    ]);
    expect(
      stockValueOf(
        [
          { productId: 'p1', qty: 4 },
          { productId: 'p2', qty: -3 },
          { productId: 'p3', qty: 9 },
        ],
        costs,
      ),
    ).toBe(1000);
  });
});
