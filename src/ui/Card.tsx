import { useId, type ReactNode } from 'react';

type CardProps = {
  title?: string;
  actions?: ReactNode;
  /** Remove body padding, e.g. for tables. */
  flush?: boolean;
  className?: string;
  children: ReactNode;
};

export function Card({ title, actions, flush = false, className = '', children }: CardProps) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={title ? titleId : undefined}
      className={`rounded-xl border border-neutral-200 bg-white ${className}`}
    >
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 px-5 py-3">
          {title && (
            <h2 id={titleId} className="text-sm font-semibold text-neutral-900">
              {title}
            </h2>
          )}
          {actions}
        </div>
      )}
      <div className={flush ? '' : 'p-5'}>{children}</div>
    </section>
  );
}
