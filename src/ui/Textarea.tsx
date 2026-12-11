import { forwardRef, type TextareaHTMLAttributes } from 'react';
import { controlClass } from './control';
import { useFieldInvalid, useFieldProps } from './field-context';

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  invalid?: boolean;
};

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { invalid, className = '', rows = 3, ...rest },
  ref,
) {
  const field = useFieldProps();
  const fieldInvalid = useFieldInvalid();
  return (
    <textarea
      ref={ref}
      rows={rows}
      {...field}
      className={controlClass(invalid ?? fieldInvalid, `h-auto py-2 ${className}`)}
      {...rest}
    />
  );
});
