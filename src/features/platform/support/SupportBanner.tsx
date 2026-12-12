import { t } from '../../../lib/i18n';
import { Button } from '../../../ui';
import { EyeIcon } from '../../../ui/icons';

type Props = { companyName: string; onExit: () => void };

/** Always visible in support mode, so nobody forgets they are looking at a customer's data. */
export function SupportBanner({ companyName, onExit }: Props) {
  return (
    <div
      role="status"
      className="sticky top-0 z-10 -mx-4 -mt-4 mb-4 flex flex-wrap items-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2.5 md:-mx-6 md:-mt-6 md:px-6"
    >
      <EyeIcon className="size-5 shrink-0 text-amber-700" />
      <p className="min-w-0 flex-1 text-sm text-amber-900">
        <span className="font-semibold">{t('platform.support.banner')}</span>
        <span className="mx-2 text-amber-400" aria-hidden="true">
          ·
        </span>
        <span className="truncate">{companyName}</span>
      </p>
      <Button variant="secondary" size="sm" onClick={onExit}>
        {t('platform.support.exit')}
      </Button>
    </div>
  );
}
