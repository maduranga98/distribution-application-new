import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';

type OptionCardProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'title'> & {
  title: string;
  children: ReactNode;
  selected: boolean;
};

/** A radio choice shown as a card with a title and a plain explanation. */
export const OptionCard = forwardRef<HTMLInputElement, OptionCardProps>(function OptionCard(
  { title, children, selected, className = '', ...rest },
  ref,
) {
  return (
    <label
      className={`flex cursor-pointer gap-3 rounded-xl border p-4 transition-colors ${
        selected
          ? 'border-accent-600 bg-accent-50'
          : 'border-neutral-200 bg-white hover:border-neutral-300'
      } ${className}`}
    >
      <input ref={ref} type="radio" className="mt-1 size-4 shrink-0 accent-accent-600" {...rest} />
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-neutral-900">{title}</span>
        <span className="mt-1 block text-sm text-neutral-600">{children}</span>
      </span>
    </label>
  );
});
