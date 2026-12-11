import { forwardRef, type InputHTMLAttributes } from 'react';
import { controlClass } from './control';
import { useFieldInvalid, useFieldProps } from './field-context';

export type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> & {
  invalid?: boolean;
};

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { invalid, className = '', ...rest },
  ref,
) {
  const field = useFieldProps();
  const fieldInvalid = useFieldInvalid();
  return (
    <input
      ref={ref}
      {...field}
      className={controlClass(invalid ?? fieldInvalid, className)}
      {...rest}
    />
  );
});
