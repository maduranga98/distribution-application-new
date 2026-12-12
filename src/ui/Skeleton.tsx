type SkeletonProps = { className?: string };

/** A pulsing placeholder block. Hidden from assistive technology. */
export function Skeleton({ className = '' }: SkeletonProps) {
  return <div aria-hidden="true" className={`animate-pulse rounded bg-neutral-100 ${className}`} />;
}

type TableSkeletonProps = { rows?: number; columns?: number; label: string };

/** Placeholder rows for a table that is loading. `label` is announced to screen readers. */
export function TableSkeleton({ rows = 6, columns = 5, label }: TableSkeletonProps) {
  return (
    <div role="status" aria-busy="true" className="rounded-xl border border-neutral-200 bg-white">
      <span className="sr-only">{label}</span>
      <div className="flex gap-3 border-b border-neutral-100 p-3">
        <Skeleton className="h-10 w-full sm:w-72" />
        <Skeleton className="ml-auto h-10 w-24" />
      </div>
      <div className="divide-y divide-neutral-100">
        {Array.from({ length: rows }, (_, row) => (
          <div key={row} className="flex gap-4 px-4 py-3.5">
            {Array.from({ length: columns }, (_, column) => (
              <Skeleton key={column} className={`h-4 ${column === 0 ? 'w-1/4' : 'flex-1'}`} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
