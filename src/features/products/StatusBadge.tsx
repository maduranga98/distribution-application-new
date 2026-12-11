import { t } from '../../lib/i18n';
import { Badge } from '../../ui';

export function StatusBadge({ active }: { active: boolean }) {
  return active ? (
    <Badge tone="success">{t('products.status.active')}</Badge>
  ) : (
    <Badge>{t('products.status.inactive')}</Badge>
  );
}
