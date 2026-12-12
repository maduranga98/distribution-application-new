import { describe, expect, it } from 'vitest';
import {
  applyCounts,
  changeValue,
  differenceMovement,
  needsApproval,
  planFinish,
  type StocktakeLine,
} from './stocktake';

// The same table lives in functions/src/stock/stocktake.test.ts. Keep them identical.

type Case = {
  name: string;
  /** [productId, expected when frozen, counted] */
  lines: [string, number, number | null][];
  /** Balance at the moment of finishing, by product. */
  now: Record<string, number>;
  /** Expected difference by product. */
  differences: Record<string, number>;
  problems?: [string, string][];
};

const TABLE: Case[] = [
  {
    name: 'nothing moved during the count: difference is count minus expected',
    lines: [['p1', 10, 8]],
    now: { p1: 10 },
    differences: { p1: -2 },
  },
  {
    name: 'a sale during the count is respected (3 sold, 7 counted: no difference)',
    lines: [['p1', 10, 7]],
    now: { p1: 7 },
    differences: { p1: 0 },
  },
  {
    name: 'a sale during the count and one missing unit',
    lines: [['p1', 10, 6]],
    now: { p1: 7 },
    differences: { p1: -1 },
  },
  {
    name: 'loading made during the count is respected',
    lines: [['p1', 10, 4]],
    now: { p1: 4 },
    differences: { p1: 0 },
  },
  {
    name: 'stock received during the count and counted',
    lines: [['p1', 5, 12]],
    now: { p1: 9 },
    differences: { p1: 3 },
  },
  {
    name: 'stock found where none was expected',
    lines: [['p1', 0, 3]],
    now: {},
    differences: { p1: 3 },
  },
  {
    name: 'a negative balance is brought back to the count',
    lines: [['p1', -2, 0]],
    now: { p1: -2 },
    differences: { p1: 2 },
  },
  {
    name: 'uncounted lines are left alone, counted ones compared',
    lines: [
      ['p1', 10, null],
      ['p2', 4, 5],
    ],
    now: { p1: 6, p2: 4 },
    differences: { p1: 0, p2: 1 },
  },
  {
    name: 'a count that is not a whole number stops the finish',
    lines: [
      ['p1', 3, 2.5],
      ['p2', 3, -1],
    ],
    now: { p1: 3, p2: 3 },
    differences: { p1: 0, p2: 0 },
    problems: [
      ['p1', 'invalid_count'],
      ['p2', 'invalid_count'],
    ],
  },
];

const toLines = (rows: Case['lines']): StocktakeLine[] =>
  rows.map(([productId, expected, counted]) => ({ productId, expected, counted }));

describe('planFinish', () => {
  for (const row of TABLE) {
    it(row.name, () => {
      const plan = planFinish(toLines(row.lines), (id) => row.now[id] ?? 0, false);
      const differences = Object.fromEntries(plan.lines.map((l) => [l.productId, l.difference]));
      expect(differences).toEqual(row.differences);
      expect(plan.problems.map((p) => [p.productId, p.reason])).toEqual(row.problems ?? []);
      expect(plan.changes.every((l) => l.counted !== null && l.difference !== 0)).toBe(true);
    });
  }

  it('keeps the frozen expected and the balance read now on every line', () => {
    const plan = planFinish([{ productId: 'p1', expected: 10, counted: 6 }], () => 7, false);
    expect(plan.lines[0]).toEqual({
      productId: 'p1',
      expected: 10,
      counted: 6,
      balance: 7,
      difference: -1,
    });
  });
});

describe('differenceMovement', () => {
  it('posts an increase to the location and a decrease from it', () => {
    expect(differenceMovement('dist_d1', 3)).toEqual({
      qty: 3,
      fromLocation: null,
      toLocation: 'dist_d1',
    });
    expect(differenceMovement('dist_d1', -2)).toEqual({
      qty: 2,
      fromLocation: 'dist_d1',
      toLocation: null,
    });
  });
});

describe('applyCounts', () => {
  it('overlays the live counts and lets null mean not counted', () => {
    const lines: StocktakeLine[] = [
      { productId: 'p1', expected: 5, counted: null },
      { productId: 'p2', expected: 5, counted: 4 },
      { productId: 'p3', expected: 5, counted: null },
    ];
    expect(applyCounts(lines, { p1: 5, p2: null }).map((l) => l.counted)).toEqual([5, null, null]);
  });
});

describe('approval threshold', () => {
  const rows: [number, number, boolean][] = [
    [1_000_000, 0, false], // 0 means always allowed
    [500, 1000, false],
    [1000, 1000, false], // equal to the threshold is allowed
    [1001, 1000, true],
  ];
  for (const [value, threshold, expected] of rows) {
    it(`value ${value} against threshold ${threshold}`, () => {
      expect(needsApproval(value, threshold)).toBe(expected);
    });
  }

  it('values a change at cost by its absolute size', () => {
    expect(changeValue(-3, 250)).toBe(750);
    expect(changeValue(4, 250)).toBe(1000);
    expect(() => changeValue(Number.MAX_SAFE_INTEGER, 10)).toThrow(RangeError);
  });
});
