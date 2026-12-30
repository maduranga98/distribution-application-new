import { useId } from 'react';
import { isMonth, nextMonth, previousMonth } from '../lib/monthlySales';
import { t } from '../lib/i18n';
import { Button } from './Button';
import { Input } from './Input';

type MonthPickerProps = {
  /** YYYY-MM. */
  value: string;
  onChange: (month: string) => void;
  /** The latest month that may be chosen, YYYY-MM; defaults to no limit. */
  max?: string;
  label?: string;
  className?: string;
};

/** A month chosen with arrows or the browser's month control. */
export function MonthPicker({ value, onChange, max, label, className = '' }: MonthPickerProps) {
  const id = useId();
  const canNext = max === undefined || value < max;
  return (
    <div className={`month-picker flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-sm font-medium text-neutral-700">
        {label ?? t('month.label')}
      </label>
      <div className="flex items-center gap-1.5">
        <Button
          variant="secondary"
          size="sm"
          aria-label={t('month.previous')}
          onClick={() => onChange(previousMonth(value))}
        >
          ‹
        </Button>
        <Input
          id={id}
          type="month"
          value={value}
          max={max}
          className="w-40"
          onChange={(event) => {
            const next = event.target.value;
            if (isMonth(next) && (max === undefined || next <= max)) onChange(next);
          }}
        />
        <Button
          variant="secondary"
          size="sm"
          aria-label={t('month.next')}
          disabled={!canNext}
          onClick={() => onChange(nextMonth(value))}
        >
          ›
        </Button>
      </div>
    </div>
  );
}
