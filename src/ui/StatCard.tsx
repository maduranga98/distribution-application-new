import type { ReactNode } from 'react';

type StatCardProps = {
  label: string;
  value: ReactNode;
  hint?: string;
  loading?: boolean;
};

export function StatCard({ label, value, hint, loading = false }: StatCardProps) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4 xl:p-5">
      <p className="text-sm text-neutral-500">{label}</p>
      {loading ? (
        <div className="mt-2 h-8 w-24 animate-pulse rounded bg-neutral-100" aria-hidden="true" />
      ) : (
        <p className="mt-1 break-words text-xl font-semibold tracking-tight tabular-nums xl:text-2xl">
          {value}
        </p>
      )}
      {hint && <p className="mt-1 text-xs text-neutral-500">{hint}</p>}
    </div>
  );
}
