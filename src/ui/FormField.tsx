import { useId, type ReactNode } from 'react';
import { FieldContext } from './field-context';

type FormFieldProps = {
  label: string;
  /** Error text; also marks the wrapped control as invalid. */
  error?: string;
  hint?: string;
  required?: boolean;
  className?: string;
  /** An Input, Select, Textarea or MoneyInput; it picks up id and aria props. */
  children: ReactNode;
};

export function FormField({
  label,
  error,
  hint,
  required,
  className = '',
  children,
}: FormFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = error ? errorId : hint ? hintId : undefined;

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-sm font-medium text-neutral-700">
        {label}
        {required && (
          <span className="ml-0.5 text-red-600" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <FieldContext.Provider
        value={{ id, describedBy, invalid: Boolean(error), required: Boolean(required) }}
      >
        {children}
      </FieldContext.Provider>
      {error ? (
        <p id={errorId} role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-sm text-neutral-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
