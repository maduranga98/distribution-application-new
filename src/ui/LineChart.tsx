import { useId, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  areaPath,
  linePath,
  nearestIndex,
  niceMax,
  seriesPoints,
  yTicks,
  type ChartBox,
} from '../lib/chart';

type LineChartProps = {
  /** One value per label, in order. */
  values: readonly number[];
  labels: readonly string[];
  /** A value as the reader sees it (the readout and the screen reader table). */
  formatValue: (value: number) => string;
  /** A value as a short axis label. */
  formatTick: (value: number) => string;
  /** What the chart shows, for screen readers. */
  ariaLabel: string;
  className?: string;
};

const BOX: ChartBox = { width: 640, height: 220, left: 52, right: 12, top: 12, bottom: 26 };

/**
 * A line chart drawn as one SVG: a few gridlines, the line, a soft fill and a
 * readout for the point under the pointer (or chosen with the arrow keys).
 * It has no dependencies; the geometry is in lib/chart.ts.
 */
export function LineChart({
  values,
  labels,
  formatValue,
  formatTick,
  ariaLabel,
  className = '',
}: LineChartProps) {
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...values));
  const ticks = yTicks(max, 4);
  const points = seriesPoints(values, max, BOX);
  const baseline = BOX.height - BOX.bottom;
  const current = active !== null ? points[active] : undefined;
  const lastIndex = values.length - 1;

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * BOX.width;
    const index = nearestIndex(points, x);
    setActive(index < 0 ? null : index);
  };

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    if (values.length === 0) return;
    const from = active ?? (event.key === 'ArrowLeft' ? values.length : -1);
    if (event.key === 'ArrowRight') setActive(Math.min(lastIndex, from + 1));
    else if (event.key === 'ArrowLeft') setActive(Math.max(0, from - 1));
    else if (event.key === 'Home') setActive(0);
    else if (event.key === 'End') setActive(lastIndex);
    else if (event.key === 'Escape') setActive(null);
    else return;
    event.preventDefault();
  };

  const readoutIndex = active ?? (lastIndex >= 0 ? lastIndex : null);
  const readoutLabel = readoutIndex === null ? '' : (labels[readoutIndex] ?? '');
  const readoutValue = readoutIndex === null ? '' : formatValue(values[readoutIndex] ?? 0);
  const axisLabels: { index: number; anchor: 'start' | 'middle' | 'end' }[] =
    values.length > 2
      ? [
          { index: 0, anchor: 'start' },
          { index: Math.floor(lastIndex / 2), anchor: 'middle' },
          { index: lastIndex, anchor: 'end' },
        ]
      : values.map((_, index) => ({ index, anchor: 'middle' as const }));

  return (
    <figure className={className}>
      <figcaption className="mb-2 flex items-baseline justify-between gap-3 text-sm">
        <span className="text-neutral-500">{readoutLabel}</span>
        <span className="font-semibold tabular-nums text-neutral-900">{readoutValue}</span>
      </figcaption>
      <svg
        viewBox={`0 0 ${BOX.width} ${BOX.height}`}
        role="img"
        aria-labelledby={`${id}-title`}
        tabIndex={0}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setActive(null)}
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
        className="h-auto w-full touch-none text-accent-600"
      >
        <title id={`${id}-title`}>{ariaLabel}</title>
        {ticks.map((tick, tickIndex) => {
          const y = baseline - ((baseline - BOX.top) * tick) / max;
          return (
            <g key={tickIndex}>
              <line
                x1={BOX.left}
                x2={BOX.width - BOX.right}
                y1={y}
                y2={y}
                className="stroke-neutral-200"
                strokeWidth={1}
              />
              <text
                x={BOX.left - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-neutral-500 text-[11px]"
              >
                {formatTick(tick)}
              </text>
            </g>
          );
        })}
        {values.length > 1 && (
          <path d={areaPath(points, baseline)} className="fill-accent-100" opacity={0.6} />
        )}
        <path
          d={linePath(points)}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {axisLabels.map(({ index, anchor }) => (
          <text
            key={index}
            x={points[index]?.x ?? 0}
            y={BOX.height - 6}
            textAnchor={anchor}
            className="fill-neutral-500 text-[11px]"
          >
            {labels[index] ?? ''}
          </text>
        ))}
        {current && (
          <g>
            <line
              x1={current.x}
              x2={current.x}
              y1={BOX.top}
              y2={baseline}
              className="stroke-neutral-300"
              strokeWidth={1}
            />
            <circle
              cx={current.x}
              cy={current.y}
              r={4}
              fill="white"
              stroke="currentColor"
              strokeWidth={2}
            />
          </g>
        )}
      </svg>
      {/* A table ignores a 1px width, so the hiding goes on a wrapper. */}
      <div className="sr-only">
        <table>
          <caption>{ariaLabel}</caption>
          <tbody>
            {labels.map((label, index) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{formatValue(values[index] ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
