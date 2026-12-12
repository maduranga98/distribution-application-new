import { barPercent } from '../lib/chart';

export type BarItem = {
  id: string;
  label: string;
  /** The number the bar is drawn from. */
  value: number;
  /** The value as text, shown at the right. */
  valueLabel: string;
  hint?: string;
};

type BarListProps = {
  items: readonly BarItem[];
  /** Shown when there are no items. */
  empty: string;
  /** Name of the list, for screen readers. */
  label: string;
};

/** A ranked list of horizontal bars: label and value on one line, the bar under it. */
export function BarList({ items, empty, label }: BarListProps) {
  if (items.length === 0)
    return <p className="py-6 text-center text-sm text-neutral-500">{empty}</p>;
  const max = Math.max(...items.map((item) => item.value));
  return (
    <ul aria-label={label} className="flex flex-col gap-3">
      {items.map((item) => (
        <li key={item.id}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-neutral-900" title={item.label}>
              {item.label}
              {item.hint && <span className="ml-2 text-xs text-neutral-500">{item.hint}</span>}
            </span>
            <span className="shrink-0 font-medium tabular-nums text-neutral-900">
              {item.valueLabel}
            </span>
          </div>
          <div
            className="mt-1 h-1.5 overflow-hidden rounded-full bg-neutral-100"
            aria-hidden="true"
          >
            <div
              className="h-full rounded-full bg-accent-600"
              style={{ width: `${barPercent(item.value, max)}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
