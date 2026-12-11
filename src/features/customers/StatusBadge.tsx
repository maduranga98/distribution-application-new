import { t } from '../../lib/i18n';
import { Badge } from '../../ui';

export function StatusBadge({ active, merged = false }: { active: boolean; merged?: boolean }) {
  if (merged) return <Badge tone="warning">{t('customers.status.merged')}</Badge>;
  return active ? (
    <Badge tone="success">{t('customers.status.active')}</Badge>
  ) : (
    <Badge>{t('customers.status.inactive')}</Badge>
  );
}
