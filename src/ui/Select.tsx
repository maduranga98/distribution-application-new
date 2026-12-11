import { forwardRef, type SelectHTMLAttributes } from 'react';
import { controlClass } from './control';
import { useFieldInvalid, useFieldProps } from './field-context';

export type SelectOption = { value: string; label: string; disabled?: boolean };

export type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size' | 'children'> & {
  options: readonly SelectOption[];
  /** Adds an empty first option with this text. */
  placeholder?: string;
  invalid?: boolean;
};

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { options, placeholder, invalid, className = '', ...rest },
  ref,
) {
  const field = useFieldProps();
  const fieldInvalid = useFieldInvalid();
  return (
    <select
      ref={ref}
      {...field}
      className={controlClass(invalid ?? fieldInvalid, className)}
      {...rest}
    >
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((option) => (
        <option key={option.value} value={option.value} disabled={option.disabled}>
          {option.label}
        </option>
      ))}
    </select>
  );
});
