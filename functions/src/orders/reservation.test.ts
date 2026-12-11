import { describe, expect, it } from 'vitest';
import {
  applyDelta,
  availableQty,
  heldQty,
  isHolding,
  planSet,
  releaseDeltas,
  reservationShortages,
} from './reservation';

describe('reservation arithmetic', () => {
  it('works out available stock as on hand minus reserved', () => {
    expect(availableQty(100, 30)).toBe(70);
    expect(availableQty(10, 10)).toBe(0);
    expect(availableQty(5, 8)).toBe(-3);
  });

  it('flags lines that ask for more than is available', () => {
    const lines = [
      { productId: 'a', name: 'A', qty: 60 },
      { productId: 'b', name: 'B', qty: 10 },
    ];
    const onHand = new Map([
      ['a', 100],
      ['b', 10],
    ]);
    const reserved = new Map([['a', 50]]);
    expect(reservationShortages(lines, onHand, reserved, false)).toEqual([
      { productId: 'a', name: 'A', available: 50, requested: 60 },
    ]);
  });

  it('lets a line take exactly what is available', () => {
    const lines = [{ productId: 'a', name: 'A', qty: 50 }];
    expect(reservationShortages(lines, new Map([['a', 100]]), new Map([['a', 50]]), false)).toEqual(
      [],
    );
  });

  it('treats an unknown product as having nothing', () => {
    const lines = [{ productId: 'x', name: 'X', qty: 1 }];
    expect(reservationShortages(lines, new Map(), new Map(), false)).toHaveLength(1);
  });

  it('reports no shortage when negative stock is allowed', () => {
    const lines = [{ productId: 'a', name: 'A', qty: 500 }];
    expect(reservationShortages(lines, new Map([['a', 1]]), new Map(), true)).toEqual([]);
  });

  it('never reports a negative available figure', () => {
    const lines = [{ productId: 'a', name: 'A', qty: 5 }];
    const [short] = reservationShortages(lines, new Map([['a', 2]]), new Map([['a', 9]]), false);
    expect(short?.available).toBe(0);
  });

  it('counts only reserved and picked reservations as holding stock', () => {
    expect(isHolding('reserved')).toBe(true);
    expect(isHolding('picked')).toBe(true);
    expect(isHolding('released')).toBe(false);
    expect(isHolding('dispatched')).toBe(false);
    expect(heldQty({ qty: 7, status: 'picked' })).toBe(7);
    expect(heldQty({ qty: 7, status: 'released' })).toBe(0);
    expect(heldQty(null)).toBe(0);
  });

  it('releases what each reservation held, and skips ended ones', () => {
    const deltas = releaseDeltas([
      { productId: 'a', qty: 30, status: 'reserved' },
      { productId: 'b', qty: 12, status: 'picked' },
      { productId: 'c', qty: 0, status: 'released' },
      { productId: 'd', qty: 9, status: 'dispatched' },
    ]);
    expect([...deltas.entries()]).toEqual([
      ['a', -30],
      ['b', -12],
    ]);
  });

  it('fixes a reservation to the quantity set and returns the shortfall', () => {
    const plan = planSet(
      [
        { productId: 'a', accepted: 30, set: 30 },
        { productId: 'b', accepted: 20, set: 15 },
        { productId: 'c', accepted: 10, set: 0 },
      ],
      new Map([
        ['a', 30],
        ['b', 20],
        ['c', 10],
      ]),
    );
    expect(plan).toEqual([
      { productId: 'a', held: 30, delta: 0, status: 'picked' },
      { productId: 'b', held: 15, delta: -5, status: 'picked' },
      { productId: 'c', held: 0, delta: -10, status: 'released' },
    ]);
  });

  it('adds the whole quantity when no reservation exists yet', () => {
    const [line] = planSet([{ productId: 'a', accepted: 4, set: 4 }], new Map());
    expect(line?.delta).toBe(4);
  });

  it('keeps a reserved total at zero or above', () => {
    expect(applyDelta(10, -4)).toBe(6);
    expect(applyDelta(3, -10)).toBe(0);
  });
});
