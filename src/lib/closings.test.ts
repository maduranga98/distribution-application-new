import { describe, expect, it } from 'vitest';
import {
  closingActions,
  differenceKind,
  filterClosings,
  mustAskStaff,
  notYetClosed,
  openShortageTotals,
  parseClosing,
  parseShortage,
  stockRows,
  ALL_CLOSINGS,
} from './closings';

const BASE = {
  distributorId: 'd1',
  vehicleId: 'v1',
  repId: 'rep1',
  date: '2026-12-10',
  status: 'submitted',
  version: 1,
  declared: { stock: [{ productId: 'p1', qty: 5 }], cash: 100, cheques: 0, chequeCount: 0 },
};

const READY = {
  ...BASE,
  expected: { stock: [{ productId: 'p1', qty: 6 }], cash: 100, cheques: 0, chequeCount: 0 },
  expectedVersion: 1,
  differences: { stock: [{ productId: 'p1', qty: -1 }], cash: 0, cheques: 0 },
};

describe('parseClosing', () => {
  it('reads a closing the trigger has finished', () => {
    const closing = parseClosing('v1_2026-12-10', READY);
    expect(closing.expected?.stock).toEqual([{ productId: 'p1', qty: 6 }]);
    expect(closing.differences?.stock).toEqual([{ productId: 'p1', qty: -1 }]);
    expect(closingActions(closing)).toEqual({ canApprove: true, canReject: true, canAdjust: true });
  });

  it('treats figures of an older version as not ready', () => {
    const closing = parseClosing('x', { ...READY, version: 2 });
    expect(closing.expected).toBeNull();
    expect(closing.differences).toBeNull();
    expect(differenceKind(closing)).toBe('pending');
    expect(closingActions(closing)).toEqual({
      canApprove: false,
      canReject: true,
      canAdjust: false,
    });
  });

  it('survives garbage', () => {
    const closing = parseClosing('x', 'nonsense');
    expect(closing.status).toBe('submitted');
    expect(closing.declared).toEqual({ stock: [], cash: 0, cheques: 0, chequeCount: 0 });
  });

  it('reads the correction history oldest first', () => {
    const at = (iso: string) => ({ toDate: () => new Date(iso) });
    const closing = parseClosing('x', {
      ...READY,
      history: [
        {
          at: at('2026-12-10T12:00:00Z'),
          by: 'u',
          note: 'second',
          before: BASE.declared,
          after: BASE.declared,
        },
        {
          at: at('2026-12-10T10:00:00Z'),
          by: 'u',
          note: 'first',
          before: BASE.declared,
          after: BASE.declared,
        },
      ],
    });
    expect(closing.history.map((entry) => entry.note)).toEqual(['first', 'second']);
  });

  it('does not offer actions on a closing that is decided', () => {
    for (const status of ['approved', 'rejected']) {
      const closing = parseClosing('x', { ...READY, status });
      expect(closingActions(closing)).toEqual({
        canApprove: false,
        canReject: false,
        canAdjust: false,
      });
    }
    expect(closingActions(parseClosing('x', { ...READY, status: 'adjusted' })).canApprove).toBe(
      true,
    );
  });
});

describe('differenceKind', () => {
  const kind = (stock: number, cash: number, cheques: number) =>
    differenceKind({
      differences: { stock: stock === 0 ? [] : [{ productId: 'p', qty: stock }], cash, cheques },
    });

  it('names short, over, mixed and none', () => {
    expect(kind(0, 0, 0)).toBe('none');
    expect(kind(-1, 0, 0)).toBe('short');
    expect(kind(0, -100, 0)).toBe('short');
    expect(kind(2, 0, 0)).toBe('over');
    expect(kind(0, 0, 500)).toBe('over');
    expect(kind(-1, 0, 500)).toBe('mixed');
  });
});

describe('filterClosings', () => {
  const rows = [
    parseClosing('a', READY),
    parseClosing('b', { ...READY, vehicleId: 'v2', repId: 'rep2', status: 'approved' }),
    parseClosing('c', { ...READY, date: '2026-12-09' }),
  ];

  it('filters by date, vehicle, rep and status together', () => {
    expect(filterClosings(rows, ALL_CLOSINGS)).toHaveLength(3);
    expect(filterClosings(rows, { ...ALL_CLOSINGS, date: '2026-12-10' }).map((r) => r.id)).toEqual([
      'a',
      'b',
    ]);
    expect(filterClosings(rows, { ...ALL_CLOSINGS, vehicleId: 'v2' }).map((r) => r.id)).toEqual([
      'b',
    ]);
    expect(filterClosings(rows, { ...ALL_CLOSINGS, repId: 'rep1' }).map((r) => r.id)).toEqual([
      'a',
      'c',
    ]);
    expect(filterClosings(rows, { ...ALL_CLOSINGS, status: 'approved' }).map((r) => r.id)).toEqual([
      'b',
    ]);
    expect(
      filterClosings(rows, { date: '2026-12-10', vehicleId: 'v2', repId: 'rep1', status: 'all' }),
    ).toEqual([]);
  });
});

describe('notYetClosed', () => {
  const loading = (vehicleId: string, date: string, status = 'posted') => ({
    id: `${vehicleId}${date}`,
    distributorId: 'd1',
    vehicleId,
    date,
    status,
  });

  it('lists vehicles loaded today with no closing today, once each', () => {
    expect(
      notYetClosed(
        [
          loading('v2', '2026-12-10'),
          loading('v2', '2026-12-10'),
          loading('v1', '2026-12-10'),
          loading('v3', '2026-12-10'),
          loading('v4', '2026-12-09'),
          loading('v5', '2026-12-10', 'cancelled'),
        ],
        [
          { vehicleId: 'v1', date: '2026-12-10' },
          { vehicleId: 'v3', date: '2026-12-09' },
        ],
        '2026-12-10',
      ),
    ).toEqual(['v2', 'v3']);
  });

  it('is empty when nothing was loaded', () => {
    expect(notYetClosed([], [], '2026-12-10')).toEqual([]);
  });
});

describe('shortages', () => {
  it('reads a shortage and totals only the open ones', () => {
    const rows = [
      parseShortage('a', { status: 'open', valueAtCost: 24_000, kind: 'stock', qty: 3 }),
      parseShortage('b', { status: 'open', valueAtCost: 10_000, kind: 'cash' }),
      parseShortage('c', { status: 'waived', valueAtCost: 99_000 }),
    ];
    expect(openShortageTotals(rows)).toEqual({ count: 2, value: 34_000 });
    expect(rows[1]?.kind).toBe('cash');
  });

  it('asks staff to decide a loss above the threshold, never a recovery', () => {
    expect(mustAskStaff('distributor', 101, 100, 'written_off')).toBe(true);
    expect(mustAskStaff('distributor', 100, 100, 'waived')).toBe(false);
    expect(mustAskStaff('distributor', 1_000_000, 100, 'recovered')).toBe(false);
    expect(mustAskStaff('distributor', 1_000_000, 0, 'written_off')).toBe(false);
    expect(mustAskStaff('manager', 1_000_000, 100, 'written_off')).toBe(false);
  });
});

describe('stockRows', () => {
  it('lists every product on either side with its difference', () => {
    const closing = parseClosing('x', {
      ...READY,
      declared: {
        stock: [
          { productId: 'b', qty: 3 },
          { productId: 'p1', qty: 5 },
        ],
        cash: 0,
        cheques: 0,
        chequeCount: 0,
      },
    });
    expect(stockRows(closing.expected, closing.declared)).toEqual([
      { productId: 'b', expected: 0, declared: 3, difference: 3 },
      { productId: 'p1', expected: 6, declared: 5, difference: -1 },
    ]);
  });

  it('has no expected or difference while the figures are pending', () => {
    const closing = parseClosing('x', BASE);
    expect(stockRows(closing.expected, closing.declared)).toEqual([
      { productId: 'p1', expected: null, declared: 5, difference: null },
    ]);
  });
});
