import { describe, expect, it } from 'vitest';
import {
  areaPath,
  barPercent,
  formatCompactLkr,
  linePath,
  nearestIndex,
  niceMax,
  seriesPoints,
  yTicks,
  type ChartBox,
} from './chart';

const BOX: ChartBox = { width: 120, height: 60, left: 20, right: 10, top: 10, bottom: 10 };

describe('axis', () => {
  it('rounds the top of the axis up to 1, 2 or 5 times a power of ten', () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(7)).toBe(10);
    expect(niceMax(120)).toBe(200);
    expect(niceMax(2_100)).toBe(5_000);
    expect(niceMax(5_000)).toBe(5_000);
    expect(niceMax(Number.NaN)).toBe(1);
  });

  it('spaces the ticks evenly', () => {
    expect(yTicks(200, 4)).toEqual([0, 50, 100, 150, 200]);
  });
});

describe('paths', () => {
  it('places the first and last point on the plot edges and scales values up', () => {
    const points = seriesPoints([0, 50, 100], 100, BOX);
    expect(points[0]).toEqual({ x: 20, y: 50 });
    expect(points[1]).toEqual({ x: 65, y: 30 });
    expect(points[2]).toEqual({ x: 110, y: 10 });
  });

  it('centres a single point and clamps negatives to the baseline', () => {
    expect(seriesPoints([5], 10, BOX)[0]?.x).toBe(65);
    expect(seriesPoints([-5], 10, BOX)[0]?.y).toBe(50);
  });

  it('draws a line and closes an area', () => {
    const points = seriesPoints([0, 100], 100, BOX);
    expect(linePath(points)).toBe('M20 50 L110 10');
    expect(areaPath(points, 50)).toBe('M20 50 L110 10 L110 50 L20 50 Z');
    expect(areaPath([], 50)).toBe('');
  });

  it('finds the point nearest the pointer', () => {
    const points = seriesPoints([1, 2, 3], 3, BOX);
    expect(nearestIndex(points, 0)).toBe(0);
    expect(nearestIndex(points, 70)).toBe(1);
    expect(nearestIndex(points, 500)).toBe(2);
    expect(nearestIndex([], 10)).toBe(-1);
  });
});

describe('labels and bars', () => {
  it('shortens cents to rupee labels with integer maths', () => {
    expect(formatCompactLkr(95_000)).toBe('950');
    expect(formatCompactLkr(123_456)).toBe('1.2K');
    expect(formatCompactLkr(340_000_000)).toBe('3.4M');
    expect(formatCompactLkr(200_000_000_000)).toBe('2.0B');
    expect(formatCompactLkr(-250_000)).toBe('-2.5K');
    expect(formatCompactLkr(0)).toBe('0');
  });

  it('sizes bars against the largest value', () => {
    expect(barPercent(50, 100)).toBe(50);
    expect(barPercent(100, 100)).toBe(100);
    expect(barPercent(1, 1000)).toBe(2);
    expect(barPercent(0, 100)).toBe(0);
    expect(barPercent(5, 0)).toBe(0);
  });
});
