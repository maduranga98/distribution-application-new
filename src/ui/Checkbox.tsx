import { forwardRef, useId, type InputHTMLAttributes } from 'react';

export type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label: string;
  description?: string;
};

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, description, id, className = '', ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const descId = `${inputId}-desc`;
  return (
    <div className={`flex items-start gap-2.5 ${className}`}>
      <input
        ref={ref}
        id={inputId}
        type="checkbox"
        aria-describedby={description ? descId : undefined}
        className="mt-0.5 size-4 shrink-0 cursor-pointer rounded border-neutral-300 accent-accent-600 disabled:cursor-not-allowed"
        {...rest}
      />
      <div className="flex flex-col">
        <label htmlFor={inputId} className="cursor-pointer text-sm text-neutral-900">
          {label}
        </label>
        {description && (
          <p id={descId} className="text-sm text-neutral-500">
            {description}
          </p>
        )}
      </div>
    </div>
  );
});
