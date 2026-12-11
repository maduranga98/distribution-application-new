import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> & {
  /** Required: icon-only buttons need an accessible name. */
  label: string;
  icon: ReactNode;
  variant?: 'ghost' | 'secondary';
};

export function IconButton({
  label,
  icon,
  variant = 'ghost',
  className = '',
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-neutral-700 transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        variant === 'secondary'
          ? 'border border-neutral-300 bg-white hover:bg-neutral-50'
          : 'hover:bg-neutral-100 active:bg-neutral-200'
      } ${className}`}
      {...rest}
    >
      {icon}
    </button>
  );
}
