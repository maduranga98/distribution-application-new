import { forwardRef, useState, type InputHTMLAttributes } from 'react';
import { centsToDecimal, toCents } from '../lib/money';
import { controlClass } from './control';
import { useFieldInvalid, useFieldProps } from './field-context';

type MoneyInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'type' | 'size' | 'inputMode'
> & {
  /** Amount in integer cents, or null when empty. */
  value: number | null;
  /** Called with integer cents, or null when the field is empty or not a valid amount. */
  onChange: (cents: number | null) => void;
  invalid?: boolean;
};

const ALLOWED = /^\d*\.?\d{0,2}$/;

function parse(text: string): number | null {
  if (text === '' || text === '.') return null;
  return toCents(text);
}

/** A text field for LKR amounts: cents in, cents out, never a float. */
export const MoneyInput = forwardRef<HTMLInputElement, MoneyInputProps>(function MoneyInput(
  { value, onChange, invalid, className = '', onBlur, ...rest },
  ref,
) {
  const field = useFieldProps();
  const fieldInvalid = useFieldInvalid();
  const [text, setText] = useState(() => (value === null ? '' : centsToDecimal(value)));
  const [lastValue, setLastValue] = useState(value);

  // The parent changed the value (e.g. a form reset): show it, unless it is
  // already what the typed text means.
  if (value !== lastValue) {
    setLastValue(value);
    if (parse(text) !== value) setText(value === null ? '' : centsToDecimal(value));
  }

  return (
    <div className="relative">
      <span
        className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-neutral-500"
        aria-hidden="true"
      >
        Rs.
      </span>
      <input
        ref={ref}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        {...field}
        value={text}
        onChange={(event) => {
          const next = event.target.value.replace(/,/g, '').trim();
          if (!ALLOWED.test(next)) return;
          setText(next);
          const cents = parse(next);
          setLastValue(cents);
          onChange(cents);
        }}
        onBlur={(event) => {
          const cents = parse(text);
          setText(cents === null ? '' : centsToDecimal(cents));
          onBlur?.(event);
        }}
        className={controlClass(
          invalid ?? fieldInvalid,
          `pl-10 text-right tabular-nums ${className}`,
        )}
        {...rest}
      />
    </div>
  );
});
