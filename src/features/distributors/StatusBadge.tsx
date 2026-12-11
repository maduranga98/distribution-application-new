import { t } from '../../lib/i18n';
import { Badge } from '../../ui';

export function StatusBadge({ active }: { active: boolean }) {
  return (
    <Badge tone={active ? 'success' : 'neutral'}>
      {active ? t('distributors.status.active') : t('distributors.status.inactive')}
    </Badge>
  );
}
