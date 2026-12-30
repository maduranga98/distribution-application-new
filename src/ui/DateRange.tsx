import { useId } from 'react';
import { addDays, startOfMonth, todayColombo } from '../lib/dates';
import { t } from '../lib/i18n';
import { Button } from './Button';
import { Input } from './Input';

/** Inclusive range of YYYY-MM-DD dates (Asia/Colombo). Empty string = open end. */
export type DateRangeValue = { from: string; to: string };

type DateRangeProps = {
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
  className?: string;
};

export function DateRange({ value, onChange, className = '' }: DateRangeProps) {
  const id = useId();

  const setFrom = (from: string) =>
    onChange({ from, to: value.to && from && value.to < from ? from : value.to });
  const setTo = (to: string) =>
    onChange({ from: value.from && to && value.from > to ? to : value.from, to });

  const today = todayColombo();
  const presets: {
    key: 'today' | 'last7' | 'month' | 'clear';
    label: string;
    range: DateRangeValue;
  }[] = [
    { key: 'today', label: t('dateRange.today'), range: { from: today, to: today } },
    { key: 'last7', label: t('dateRange.last7'), range: { from: addDays(today, -6), to: today } },
    {
      key: 'month',
      label: t('dateRange.thisMonth'),
      range: { from: startOfMonth(today), to: today },
    },
    { key: 'clear', label: t('dateRange.clear'), range: { from: '', to: '' } },
  ];

  return (
    <div className={`date-range flex flex-wrap items-end gap-3 ${className}`}>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-from`} className="text-sm font-medium text-neutral-700">
          {t('dateRange.from')}
        </label>
        <Input
          id={`${id}-from`}
          type="date"
          value={value.from}
          max={value.to || undefined}
          onChange={(event) => setFrom(event.target.value)}
          className="w-40"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-to`} className="text-sm font-medium text-neutral-700">
          {t('dateRange.to')}
        </label>
        <Input
          id={`${id}-to`}
          type="date"
          value={value.to}
          min={value.from || undefined}
          onChange={(event) => setTo(event.target.value)}
          className="w-40"
        />
      </div>
      <div data-part="presets" className="flex gap-1">
        {presets.map((preset) => (
          <Button key={preset.key} variant="ghost" size="sm" onClick={() => onChange(preset.range)}>
            {preset.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
