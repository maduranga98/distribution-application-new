import { t } from '../../lib/i18n';
import { Button } from '../../ui';

type Props = {
  count: number;
  busy: boolean;
  onActivate: () => void;
  onDeactivate: () => void;
  onCategory: () => void;
  onPrice: () => void;
  onClear: () => void;
};

/** Actions for the products ticked in the list. */
export function BulkBar({
  count,
  busy,
  onActivate,
  onDeactivate,
  onCategory,
  onPrice,
  onClear,
}: Props) {
  return (
    <div
      role="region"
      aria-label={t('products.bulk.label')}
      className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-accent-200 bg-accent-50 px-4 py-2.5"
    >
      <p className="mr-2 text-sm font-medium text-accent-700" aria-live="polite">
        {t('products.bulk.selected', { count })}
      </p>
      <Button size="sm" variant="secondary" disabled={busy} onClick={onActivate}>
        {t('products.bulk.activate')}
      </Button>
      <Button size="sm" variant="secondary" disabled={busy} onClick={onDeactivate}>
        {t('products.bulk.deactivate')}
      </Button>
      <Button size="sm" variant="secondary" disabled={busy} onClick={onCategory}>
        {t('products.bulk.category')}
      </Button>
      <Button size="sm" variant="secondary" disabled={busy} onClick={onPrice}>
        {t('products.bulk.price')}
      </Button>
      <Button size="sm" variant="ghost" className="ml-auto" disabled={busy} onClick={onClear}>
        {t('products.bulk.clear')}
      </Button>
    </div>
  );
}
