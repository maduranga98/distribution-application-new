import { forwardRef, useState } from 'react';
import { fromCasesAndLoose, toCasesAndLoose, unitLabel, type BaseUnit } from '../lib/units';
import { t } from '../lib/i18n';
import { controlClass } from './control';
import { useFieldInvalid, useFieldProps } from './field-context';

type QuantityInputProps = {
  /** Quantity in base units. */
  value: number;
  /** Called with the quantity in base units. */
  onChange: (quantity: number) => void;
  /** Base units in one case. 1 shows a single field. */
  packSize: number;
  unit: BaseUnit;
  invalid?: boolean;
  disabled?: boolean;
};

const DIGITS = /^\d{0,9}$/;

function whole(text: string): number {
  return text === '' ? 0 : Number(text);
}

/**
 * A non-negative quantity entered as cases plus loose units (for a product
 * with a pack size above 1) or as plain base units. The value stays in base
 * units; a loose count above the pack size rolls into cases when the value
 * is re-read.
 */
export const QuantityInput = forwardRef<HTMLInputElement, QuantityInputProps>(
  function QuantityInput({ value, onChange, packSize, unit, invalid, disabled }, ref) {
    const field = useFieldProps();
    const fieldInvalid = useFieldInvalid();
    const size = Number.isInteger(packSize) && packSize >= 1 ? packSize : 1;
    const split = toCasesAndLoose(Math.max(0, value), size);
    const [casesText, setCasesText] = useState(String(split.cases));
    const [looseText, setLooseText] = useState(String(split.loose));
    const [lastValue, setLastValue] = useState(value);
    const [lastSize, setLastSize] = useState(size);

    // The parent changed the value or the pack size: show it, unless the typed
    // text already means the same quantity.
    if (value !== lastValue || size !== lastSize) {
      setLastValue(value);
      setLastSize(size);
      if (fromCasesAndLoose(whole(casesText), whole(looseText), size) !== value) {
        setCasesText(String(split.cases));
        setLooseText(String(split.loose));
      }
    }

    const update = (nextCases: string, nextLoose: string) => {
      const quantity = fromCasesAndLoose(whole(nextCases), whole(nextLoose), size);
      setLastValue(quantity);
      onChange(quantity);
    };

    const className = controlClass(invalid ?? fieldInvalid, 'text-right tabular-nums');
    const suffix = unitLabel(unit);

    if (size === 1) {
      return (
        <div className="relative">
          <input
            ref={ref}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            {...field}
            disabled={disabled}
            value={looseText}
            onChange={(event) => {
              if (!DIGITS.test(event.target.value)) return;
              setLooseText(event.target.value);
              update('0', event.target.value);
            }}
            onBlur={() => setLooseText(String(whole(looseText)))}
            className={`${className} pr-12`}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-neutral-500"
          >
            {suffix}
          </span>
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <input
              ref={ref}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              {...field}
              disabled={disabled}
              value={casesText}
              onChange={(event) => {
                if (!DIGITS.test(event.target.value)) return;
                setCasesText(event.target.value);
                update(event.target.value, looseText);
              }}
              onBlur={() => setCasesText(String(whole(casesText)))}
              className={`${className} pr-14`}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-neutral-500"
            >
              {t('products.qty.casesSuffix')}
            </span>
          </div>
          <div className="relative flex-1">
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              aria-label={t('products.qty.looseLabel', { unit: suffix })}
              aria-invalid={(invalid ?? fieldInvalid) || undefined}
              disabled={disabled}
              value={looseText}
              onChange={(event) => {
                if (!DIGITS.test(event.target.value)) return;
                setLooseText(event.target.value);
                update(casesText, event.target.value);
              }}
              onBlur={() => {
                // Roll extra loose units into cases once typing is done.
                const quantity = fromCasesAndLoose(whole(casesText), whole(looseText), size);
                const rolled = toCasesAndLoose(quantity, size);
                setCasesText(String(rolled.cases));
                setLooseText(String(rolled.loose));
              }}
              className={`${className} pr-12`}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-neutral-500"
            >
              {suffix}
            </span>
          </div>
        </div>
        <p className="text-sm text-neutral-500">
          {t('products.qty.total', { count: value, unit: suffix })}
        </p>
      </div>
    );
  },
);
