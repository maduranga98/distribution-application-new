/**
 * The geometry of the small SVG charts: scales, ticks and paths. Pure, so it is
 * unit tested. Values are whole numbers (cents or counts); the drawing uses
 * floats because pixels are not money.
 */

export type ChartBox = {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
};
export type Point = { x: number; y: number };

/** The smallest 1, 2, 5 × 10^n at or above `value` (at least 1), for an axis top. */
export function niceMax(value: number): number {
  if (!Number.isFinite(value) || value <= 1) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 5, 10]) {
    if (step * magnitude >= value) return step * magnitude;
  }
  return 10 * magnitude;
}

/** `count + 1` evenly spaced tick values from 0 up to `max`. */
export function yTicks(max: number, count = 4): number[] {
  return Array.from({ length: count + 1 }, (_, index) => Math.round((max * index) / count));
}

/** Pixel points for a series, spread evenly across the plot area. */
export function seriesPoints(values: readonly number[], max: number, box: ChartBox): Point[] {
  const plotWidth = box.width - box.left - box.right;
  const plotHeight = box.height - box.top - box.bottom;
  const last = Math.max(1, values.length - 1);
  return values.map((value, index) => ({
    x: box.left + (values.length === 1 ? plotWidth / 2 : (plotWidth * index) / last),
    y: box.top + plotHeight - (plotHeight * Math.max(0, value)) / Math.max(1, max),
  }));
}

function fmt(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/** An SVG path through the points. */
export function linePath(points: readonly Point[]): string {
  return points.map((p, index) => `${index === 0 ? 'M' : 'L'}${fmt(p.x)} ${fmt(p.y)}`).join(' ');
}

/** The same path closed down to the baseline, for a soft fill under the line. */
export function areaPath(points: readonly Point[], baselineY: number): string {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return '';
  return `${linePath(points)} L${fmt(last.x)} ${fmt(baselineY)} L${fmt(first.x)} ${fmt(baselineY)} Z`;
}

/** The index of the point nearest to an x position, or -1 when there are no points. */
export function nearestIndex(points: readonly Point[], x: number): number {
  let best = -1;
  let distance = Infinity;
  points.forEach((point, index) => {
    const d = Math.abs(point.x - x);
    if (d < distance) {
      distance = d;
      best = index;
    }
  });
  return best;
}

/** Whole rupees as a short label: 950, 1.2K, 3.4M, 2.0B, from cents, with integer arithmetic. */
export function formatCompactLkr(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const rupees = Math.floor(Math.abs(cents) / 100);
  const steps: readonly [number, string][] = [
    [1_000_000_000, 'B'],
    [1_000_000, 'M'],
    [1_000, 'K'],
  ];
  for (const [size, suffix] of steps) {
    if (rupees >= size) {
      const tenths = Math.floor((rupees * 10) / size);
      return `${sign}${Math.floor(tenths / 10)}.${tenths % 10}${suffix}`;
    }
  }
  return `${sign}${rupees}`;
}

/** The share of the largest value as a whole percent (0-100), for bar widths. */
export function barPercent(value: number, max: number): number {
  if (max <= 0 || value <= 0) return 0;
  return Math.max(2, Math.min(100, Math.round((value * 100) / max)));
}
