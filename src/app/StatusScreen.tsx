import type { ReactNode } from 'react';
import { Spinner } from '../ui/Spinner';
import { EmptyState } from '../ui/EmptyState';

type StatusScreenProps =
  { loading: string } | { title: string; description?: string; action?: ReactNode };

/** Full-page message shown before the shell is available. */
export function StatusScreen(props: StatusScreenProps) {
  return (
    <div className="flex h-dvh items-center justify-center">
      {'loading' in props ? (
        <div className="flex flex-col items-center gap-3 text-neutral-500">
          <Spinner size="lg" label={props.loading} />
          <p className="text-sm">{props.loading}</p>
        </div>
      ) : (
        <EmptyState title={props.title} description={props.description} action={props.action} />
      )}
    </div>
  );
}
