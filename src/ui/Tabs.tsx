import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';

export type TabItem = {
  value: string;
  label: string;
  disabled?: boolean;
  /** Rendered while this tab is active. */
  content: ReactNode;
};

type TabsProps = {
  items: readonly TabItem[];
  value: string;
  onChange: (value: string) => void;
  'aria-label': string;
};

export function Tabs({ items, value, onChange, 'aria-label': ariaLabel }: TabsProps) {
  const baseId = useId();
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const enabled = items.filter((item) => !item.disabled);
  const active = items.find((item) => item.value === value);

  const move = (event: KeyboardEvent, from: string) => {
    const index = enabled.findIndex((item) => item.value === from);
    let next: number;
    if (event.key === 'ArrowRight') next = (index + 1) % enabled.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + enabled.length) % enabled.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = enabled.length - 1;
    else return;
    event.preventDefault();
    const target = enabled[next];
    if (!target) return;
    onChange(target.value);
    refs.current.get(target.value)?.focus();
  };

  return (
    <div>
      {/* Scrolls sideways when the tabs don't fit; the line is a shadow so nothing overflows. */}
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="relative flex gap-1 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--color-neutral-200)]"
      >
        {items.map((item) => {
          const selected = item.value === value;
          return (
            <button
              key={item.value}
              ref={(node) => {
                if (node) refs.current.set(item.value, node);
                else refs.current.delete(item.value);
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${item.value}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${item.value}`}
              tabIndex={selected ? 0 : -1}
              disabled={item.disabled}
              onClick={() => onChange(item.value)}
              onKeyDown={(event) => move(event, item.value)}
              className={`h-10 shrink-0 whitespace-nowrap border-b-2 px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:-outline-offset-2 ${
                selected
                  ? 'border-accent-600 text-accent-700'
                  : 'border-transparent text-neutral-600 hover:text-neutral-900'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      {active && (
        <div
          role="tabpanel"
          id={`${baseId}-panel-${active.value}`}
          aria-labelledby={`${baseId}-tab-${active.value}`}
          tabIndex={0}
          className="pt-4"
        >
          {active.content}
        </div>
      )}
    </div>
  );
}
