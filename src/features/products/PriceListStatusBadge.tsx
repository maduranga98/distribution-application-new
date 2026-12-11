import { t } from '../../lib/i18n';
import type { PriceListStatus } from '../../lib/priceLists';
import { Badge } from '../../ui';

const TONES = { active: 'success', scheduled: 'accent', inactive: 'neutral' } as const;

export function PriceListStatusBadge({ status }: { status: PriceListStatus }) {
  return <Badge tone={TONES[status]}>{t(`products.priceLists.status.${status}`)}</Badge>;
}
