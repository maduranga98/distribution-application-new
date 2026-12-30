import { t } from '../../lib/i18n';
import { Skeleton } from '../../ui';

export function TargetsFallback({ failed }: { failed: boolean }) {
  if (failed) {
    return (
      <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
        {t('targets.loadFailed')}
      </p>
    );
  }
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-3">
      <span className="sr-only">{t('common.loading')}</span>
      {[0, 1, 2, 3].map((index) => (
        <Skeleton key={index} className="h-10 w-full" />
      ))}
    </div>
  );
}
