import { useId, useState } from 'react';
import { niceMax, yTicks, type ChartBox } from '../lib/chart';

type BarChartProps = {
  /** One value per label, in order. */
  values: readonly number[];
  labels: readonly string[];
  /** A value as the reader sees it (the readout and each bar's title). */
  formatValue: (value: number) => string;
  /** A value as a short axis label. */
  formatTick: (value: number) => string;
  ariaLabel: string;
  className?: string;
};

const BOX: ChartBox = { width: 720, height: 220, left: 52, right: 8, top: 12, bottom: 26 };

/**
 * A bar chart drawn as one SVG, for a value per day. Hover or focus a bar to read
 * it; every bar has a title for screen readers. Geometry comes from lib/chart.ts.
 */
export function BarChart({
  values,
  labels,
  formatValue,
  formatTick,
  ariaLabel,
  className = '',
}: BarChartProps) {
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...values));
  const ticks = yTicks(max, 4);
  const plotWidth = BOX.width - BOX.left - BOX.right;
  const plotHeight = BOX.height - BOX.top - BOX.bottom;
  const slot = values.length > 0 ? plotWidth / values.length : plotWidth;
  const barWidth = Math.max(2, slot * 0.7);
  const baseline = BOX.height - BOX.bottom;
  const readout = active ?? null;
  const every = values.length > 20 ? 5 : 1;

  return (
    <div className={className}>
      <p className="mb-2 h-5 text-sm text-neutral-600" aria-live="polite">
        {readout === null ? '' : `${labels[readout] ?? ''}: ${formatValue(values[readout] ?? 0)}`}
      </p>
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={`0 0 ${BOX.width} ${BOX.height}`}
        className="h-auto w-full"
        onPointerLeave={() => setActive(null)}
      >
        {ticks.map((tick) => {
          const y = baseline - (max === 0 ? 0 : (tick / max) * plotHeight);
          return (
            <g key={`${id}-${tick}`}>
              <line x1={BOX.left} x2={BOX.width - BOX.right} y1={y} y2={y} stroke="#e5e5e5" />
              <text x={BOX.left - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#737373">
                {formatTick(tick)}
              </text>
            </g>
          );
        })}
        {values.map((value, index) => {
          const height = max === 0 ? 0 : (value / max) * plotHeight;
          const x = BOX.left + index * slot + (slot - barWidth) / 2;
          return (
            <g key={labels[index] ?? index}>
              <rect
                x={x}
                y={baseline - height}
                width={barWidth}
                height={Math.max(height, value > 0 ? 1 : 0)}
                rx={1.5}
                className={active === index ? 'fill-accent-700' : 'fill-accent-600'}
                tabIndex={0}
                onPointerEnter={() => setActive(index)}
                onFocus={() => setActive(index)}
                onBlur={() => setActive(null)}
              >
                <title>{`${labels[index] ?? ''}: ${formatValue(value)}`}</title>
              </rect>
              {index % every === 0 && (
                <text
                  x={x + barWidth / 2}
                  y={BOX.height - 8}
                  textAnchor="middle"
                  fontSize="11"
                  fill="#737373"
                >
                  {index + 1}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
